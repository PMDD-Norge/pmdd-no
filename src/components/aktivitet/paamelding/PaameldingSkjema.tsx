"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Text from "@/components/text/Text";
import Button from "@/components/buttons/Button";
import InputField from "@/components/forms/inputField/InputField";
import InputTextArea from "@/components/forms/inputTextArea/InputTextArea";
import styles from "./paameldingSkjema.module.css";

type Status = "idle" | "sender" | "sendt";

const EPOST_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const PaameldingSkjema = ({
  aktivitetId,
  tittel,
}: {
  aktivitetId: string;
  tittel: string;
}) => {
  const [navn, setNavn] = useState("");
  const [epost, setEpost] = useState("");
  const [telefon, setTelefon] = useState("");
  const [kommentar, setKommentar] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [navnFeil, setNavnFeil] = useState("");
  const [epostFeil, setEpostFeil] = useState("");
  const [feilmelding, setFeilmelding] = useState("");
  const takkRef = useRef<HTMLHeadingElement>(null);
  const feilRef = useRef<HTMLDivElement>(null);

  // Flytter fokus til bekreftelsen, slik at skjermleser og tastaturbrukere
  // får med seg at påmeldingen gikk gjennom
  useEffect(() => {
    if (status === "sendt") takkRef.current?.focus();
  }, [status]);

  const sendInn = async (e: FormEvent) => {
    e.preventDefault();
    if (status === "sender") return;

    const nyttNavnFeil = navn.trim() ? "" : "Skriv inn navnet ditt.";
    const nyEpostFeil = !epost.trim()
      ? "Skriv inn e-postadressen din."
      : !EPOST_REGEX.test(epost.trim())
        ? "E-postadressen ser ikke riktig ut. Den må se slik ut: navn@eksempel.no."
        : "";
    setNavnFeil(nyttNavnFeil);
    setEpostFeil(nyEpostFeil);
    setFeilmelding("");
    if (nyttNavnFeil || nyEpostFeil) {
      document
        .getElementById(nyttNavnFeil ? "paamelding-navn" : "paamelding-epost")
        ?.focus();
      return;
    }

    setStatus("sender");
    try {
      const res = await fetch("/api/paamelding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          aktivitetId,
          navn,
          epost,
          telefon,
          kommentar,
          url: honeypot,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeilmelding(data.error ?? "Noe gikk galt. Prøv igjen.");
        setStatus("idle");
        feilRef.current?.focus();
        return;
      }
      setStatus("sendt");
    } catch {
      setFeilmelding("Noe gikk galt. Sjekk nettforbindelsen og prøv igjen.");
      setStatus("idle");
      feilRef.current?.focus();
    }
  };

  if (status === "sendt") {
    const fornavn = navn.trim().split(/\s+/)[0];
    return (
      <section className={styles.container} aria-labelledby="paamelding-takk">
        <h2
          id="paamelding-takk"
          ref={takkRef}
          tabIndex={-1}
          className={styles.takkTittel}
        >
          <Text type="h4" as="span">
            Du er påmeldt!
          </Text>
        </h2>
        <Text>
          Tusen takk, {fornavn}! Vi gleder oss til å se deg. Vi har sendt en
          bekreftelse med praktisk informasjon til {epost}. Dukker den ikke opp
          i løpet av noen minutter, kan du sjekke søppelpost-mappen.
        </Text>
      </section>
    );
  }

  return (
    <section className={styles.container} aria-labelledby="paamelding-tittel">
      <h2 id="paamelding-tittel">
        <Text type="h4" as="span">
          Meld deg på
        </Text>
      </h2>
      <form
        className={styles.skjema}
        onSubmit={sendInn}
        noValidate
        aria-label={`Påmelding til ${tittel}`}
      >
        <Text type="small">Felt merket «obligatorisk» må fylles ut.</Text>
        <InputField
          label="Navn (obligatorisk)"
          id="paamelding-navn"
          value={navn}
          onChange={setNavn}
          maxLength={100}
          autoComplete="name"
          error={navnFeil}
          required
        />
        <InputField
          label="E-post (obligatorisk)"
          id="paamelding-epost"
          type="email"
          value={epost}
          onChange={setEpost}
          maxLength={200}
          autoComplete="email"
          error={epostFeil}
          required
        />
        <InputField
          label="Telefon (valgfritt)"
          id="paamelding-telefon"
          type="tel"
          value={telefon}
          onChange={setTelefon}
          maxLength={30}
          autoComplete="tel"
        />
        <InputTextArea
          label="Kommentar (valgfritt), for eksempel spørsmål eller praktiske behov"
          id="paamelding-kommentar"
          value={kommentar}
          onChange={setKommentar}
          maxLength={500}
        />
        <input
          type="text"
          name="url"
          value={honeypot}
          onChange={(e) => setHoneypot(e.target.value)}
          className={styles.honeypot}
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
        />
        <section
          className={styles.personvern}
          aria-labelledby="paamelding-personvern"
        >
          <h3 id="paamelding-personvern" className={styles.personvernTittel}>
            <Text type="label" as="span">
              Slik behandler vi opplysningene dine
            </Text>
          </h3>
          <ul className={styles.personvernListe}>
            <li>
              <Text type="small" as="span">
                PMDD Norge er ansvarlig for opplysningene du oppgir her.
              </Text>
            </li>
            <li>
              <Text type="small" as="span">
                Vi bruker dem kun til påmeldingen: å registrere deg, sende
                bekreftelse og praktisk informasjon.
              </Text>
            </li>
            <li>
              <Text type="small" as="span">
                De deles med ansvarlig for aktiviteten, som kan være en person
                utenfor styret.
              </Text>
            </li>
            <li>
              <Text type="small" as="span">
                Opplysningene slettes senest 6 måneder etter at aktiviteten er
                avholdt.
              </Text>
            </li>
            <li>
              <Text type="small" as="span">
                Du kan be om innsyn, retting eller sletting ved å kontakte
                hei@pmdd.no.
              </Text>
            </li>
          </ul>
          <Text type="small">
            Les hele{" "}
            <Link href="/personvern" className={styles.lenke}>
              personvernerklæringen
            </Link>
            .
          </Text>
        </section>
        <div ref={feilRef} role="alert" tabIndex={-1} className={styles.feil}>
          {feilmelding && <Text>{feilmelding}</Text>}
        </div>
        <div className={styles.knapp}>
          <Button
            size="small"
            loading={status === "sender"}
            ariaDisabled={status === "sender"}
            ariaBusy={status === "sender"}
          >
            Meld meg på
          </Button>
        </div>
      </form>
    </section>
  );
};

export default PaameldingSkjema;
