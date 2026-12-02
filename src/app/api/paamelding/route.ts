import { createClient } from "@sanity/client";
import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";
import { createHash } from "node:crypto";
import { formatDatoKort } from "@/utils/aktivitetUtils";

const limiter = new Map<string, { count: number; reset: number }>();
const MAX = 5;
const WINDOW = 60 * 60 * 1000;

function allowRequest(ip: string): boolean {
  const now = Date.now();
  const entry = limiter.get(ip);
  if (!entry || now > entry.reset) {
    limiter.set(ip, { count: 1, reset: now + WINDOW });
    return true;
  }
  if (entry.count >= MAX) return false;
  entry.count++;
  return true;
}

function sanitize(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== "string") return undefined;
  const trimmed = val.replace(/<[^>]*>/g, "").trim();
  return trimmed.length > 0 ? trimmed.slice(0, maxLen) : undefined;
}

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

// Hindrer header-injection i avsender/reply-to
const stripLinjeskift = (s: string) => s.replace(/[\r\n<>"]/g, " ").trim();

const EPOST_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface AktivitetForPaamelding {
  title: string;
  dato?: string;
  tid?: string;
  sted?: string;
  paamelding?: {
    aapen?: boolean;
    ansvarlige?: { navn?: string; epost?: string }[];
    maksDeltakere?: number;
    bekreftelsestekst?: string;
  };
}

export async function POST(req: NextRequest) {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";

  if (!allowRequest(ip)) {
    return NextResponse.json(
      { error: "For mange forsøk. Prøv igjen senere." },
      { status: 429 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Ugyldig forespørsel." },
      { status: 400 },
    );
  }

  // Honeypot: roboter fyller ut feltet, mennesker ser det ikke
  if (typeof body.url === "string" && body.url.length > 0) {
    return NextResponse.json({ success: true });
  }

  const aktivitetId = sanitize(body.aktivitetId, 100);
  const navn = sanitize(body.navn, 100);
  const epost = sanitize(body.epost, 200);
  const telefon = sanitize(body.telefon, 30);
  const kommentar = sanitize(body.kommentar, 500);

  if (!aktivitetId || !navn || !epost || !EPOST_REGEX.test(epost)) {
    return NextResponse.json(
      { error: "Fyll ut navn og en gyldig e-postadresse." },
      { status: 400 },
    );
  }

  // Ansvarlig hentes fra Sanity på serveren, aldri fra klienten
  const sanity = createClient({
    projectId: process.env.NEXT_PUBLIC_SANITY_PROJECT_ID!,
    dataset: process.env.NEXT_PUBLIC_SANITY_DATASET!,
    apiVersion: "2024-01-01",
    token: process.env.SANITY_API_WRITE_TOKEN,
    useCdn: false,
  });

  const aktivitet = await sanity
    .fetch<AktivitetForPaamelding | null>(
      `*[_type == "aktivitet" && _id == $id][0]{
        title,
        "dato": detaljer.dato,
        "tid": detaljer.tid,
        "sted": detaljer.sted,
        paamelding
      }`,
      { id: aktivitetId },
    )
    .catch((err) => {
      console.error("Sanity-henting feilet:", err);
      return null;
    });

  const paamelding = aktivitet?.paamelding;
  const ansvarlige = (paamelding?.ansvarlige ?? [])
    .map((a) => ({
      navn: stripLinjeskift(a.navn ?? ""),
      epost: stripLinjeskift(a.epost ?? ""),
    }))
    .filter((a) => EPOST_REGEX.test(a.epost));
  if (!aktivitet || !paamelding?.aapen || ansvarlige.length === 0) {
    return NextResponse.json(
      { error: "Påmelding er ikke åpen for denne aktiviteten." },
      { status: 400 },
    );
  }

  const idag = new Date().toLocaleDateString("sv-SE", {
    timeZone: "Europe/Oslo",
  });
  if (aktivitet.dato && aktivitet.dato < idag) {
    return NextResponse.json(
      { error: "Aktiviteten er allerede avholdt." },
      { status: 400 },
    );
  }

  if (paamelding.maksDeltakere) {
    const antall = await sanity
      .fetch<number>(
        `count(*[_type == "paamelding" && aktivitet._ref == $id])`,
        { id: aktivitetId },
      )
      .catch(() => 0);
    if (antall >= paamelding.maksDeltakere) {
      return NextResponse.json(
        { error: "Beklager, det er ikke flere ledige plasser." },
        { status: 409 },
      );
    }
  }

  // 1) Lagre i Sanity. Fast dokument-ID per aktivitet og e-post hindrer dobbeltpåmelding.
  // Feiler dette, får ikke deltaker bekreftelse.
  const epostHash = createHash("sha256")
    .update(epost.toLowerCase())
    .digest("hex")
    .slice(0, 24);
  try {
    await sanity.create({
      _id: `paamelding.${epostHash}.${aktivitetId}`,
      _type: "paamelding",
      aktivitet: { _type: "reference", _ref: aktivitetId, _weak: true },
      navn,
      epost,
      ...(telefon && { telefon }),
      ...(kommentar && { kommentar }),
      paameldtTidspunkt: new Date().toISOString(),
    });
  } catch (err) {
    if ((err as { statusCode?: number }).statusCode === 409) {
      return NextResponse.json(
        { error: "Denne e-postadressen er allerede påmeldt." },
        { status: 409 },
      );
    }
    console.error("Sanity-skriving feilet:", err);
    return NextResponse.json(
      { error: "Kunne ikke registrere påmeldingen. Prøv igjen senere." },
      { status: 500 },
    );
  }

  // 2) Bekreftelse. Avsender er en verifisert pmdd.no-adresse, svar går til ansvarlig.
  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey) {
    const resend = new Resend(resendKey);
    // Første ansvarlig er avsendernavn. Svar går til alle ansvarlige.
    const ansvarligNavn = ansvarlige[0].navn || "PMDD Norge";
    const ansvarligEposter = ansvarlige.map((a) => a.epost);
    const kontakt = ansvarlige
      .map((a) => (a.navn ? `${a.navn} (${a.epost})` : a.epost))
      .join(" eller ");
    const detaljer = [
      aktivitet.dato && `Dato: ${formatDatoKort(aktivitet.dato)}`,
      aktivitet.tid && `Tid: ${aktivitet.tid}`,
      aktivitet.sted && `Sted: ${aktivitet.sted}`,
    ].filter(Boolean) as string[];

    const tekst = [
      `Hei ${navn}!`,
      `Vi har registrert påmeldingen din til «${aktivitet.title}».`,
      detaljer.join("\n"),
      paamelding.bekreftelsestekst,
      `Har du spørsmål eller må melde deg av? Ta kontakt med ${kontakt}.`,
      `Hilsen\n${ansvarligNavn}\nPMDD Norge`,
    ]
      .filter(Boolean)
      .join("\n\n");

    const html = tekst
      .split("\n\n")
      .map((avsnitt) => `<p>${escapeHtml(avsnitt).replace(/\n/g, "<br>")}</p>`)
      .join("");

    await resend.emails
      .send({
        from: `${ansvarligNavn} (PMDD Norge) <paamelding@pmdd.no>`,
        replyTo: ansvarligEposter,
        to: epost,
        subject: `Bekreftelse på påmelding: ${aktivitet.title}`,
        text: tekst,
        html,
      })
      .catch((err) => console.error("Bekreftelse feilet:", err));

    // Varsel til ansvarlig (og eventuell felles postboks) med hele listen så langt
    const paameldte = await sanity
      .fetch<
        { navn: string; epost: string; telefon?: string; kommentar?: string }[]
      >(`*[_type == "paamelding" && aktivitet._ref == $id] | order(paameldtTidspunkt asc){navn, epost, telefon, kommentar}`, { id: aktivitetId })
      .catch(() => []);

    const nyRad = `${navn}, ${epost}${telefon ? `, ${telefon}` : ""}${kommentar ? `\n   Kommentar: ${kommentar}` : ""}`;
    const liste = paameldte
      .map(
        (p, i) =>
          `${i + 1}. ${p.navn}, ${p.epost}${p.telefon ? `, ${p.telefon}` : ""}${p.kommentar ? `\n   Kommentar: ${p.kommentar}` : ""}`,
      )
      .join("\n");
    const varselTekst = [
      `Ny påmelding til «${aktivitet.title}»:`,
      nyRad,
      `Alle påmeldte så langt (${paameldte.length}${paamelding.maksDeltakere ? ` av ${paamelding.maksDeltakere}` : ""}):`,
      liste,
    ].join("\n\n");

    const kopi = process.env.PAAMELDING_KOPI_EPOST;
    await resend.emails
      .send({
        from: "PMDD Norge påmelding <paamelding@pmdd.no>",
        to: ansvarligEposter,
        ...(kopi && { bcc: kopi }),
        replyTo: epost,
        subject: `Ny påmelding: ${aktivitet.title} (${paameldte.length})`,
        text: varselTekst,
      })
      .catch((err) => console.error("Varsel til ansvarlig feilet:", err));
  } else {
    console.error("RESEND_API_KEY mangler, bekreftelse ikke sendt");
  }

  return NextResponse.json({ success: true });
}
