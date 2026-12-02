"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import Text from "@/components/text/Text";
import Button from "@/components/buttons/Button";
import InputField from "@/components/forms/inputField/InputField";
import InputTextArea from "@/components/forms/inputTextArea/InputTextArea";
import styles from "./paameldingSkjema.module.css";

type Status = "idle" | "sender" | "sendt" | "feil";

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
  const [feilmelding, setFeilmelding] = useState("");

  const sendInn = async (e: FormEvent) => {
    e.preventDefault();
    setStatus("sender");
    setFeilmelding("");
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
        setStatus("feil");
        return;
      }
      setStatus("sendt");
    } catch {
      setFeilmelding("Noe gikk galt. Sjekk nettforbindelsen og prøv igjen.");
      setStatus("feil");
    }
  };

  if (status === "sendt") {
    return (
      <section className={styles.container} aria-live="polite">
        <Text type="h4" as="h2">
          Takk for påmeldingen!
        </Text>
        <Text>
          Vi har sendt en bekreftelse til {epost}. Sjekk søppelpost hvis du ikke
          finner den.
        </Text>
      </section>
    );
  }

  return (
    <section className={styles.container}>
      <Text type="h4" as="h2">
        Meld deg på
      </Text>
      <form
        className={styles.skjema}
        onSubmit={sendInn}
        aria-label={`Påmelding til ${tittel}`}
      >
        <InputField
          label="Navn *"
          id="paamelding-navn"
          value={navn}
          onChange={setNavn}
          maxLength={100}
          autoComplete="name"
          required
        />
        <InputField
          label="E-post *"
          id="paamelding-epost"
          type="email"
          value={epost}
          onChange={setEpost}
          maxLength={200}
          autoComplete="email"
          required
        />
        <InputField
          label="Telefon"
          id="paamelding-telefon"
          type="tel"
          value={telefon}
          onChange={setTelefon}
          maxLength={30}
          autoComplete="tel"
        />
        <InputTextArea
          label="Kommentar (f.eks. allergier eller spørsmål)"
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
        <Text type="small">
          Opplysningene brukes til å administrere påmeldingen til denne
          aktiviteten, og deles med ansvarlig for aktiviteten. Se{" "}
          <Link href="/personvern">personvernerklæringen</Link>.
        </Text>
        {feilmelding && (
          <div role="alert" className={styles.feil}>
            <Text>{feilmelding}</Text>
          </div>
        )}
        <Button
          loading={status === "sender"}
          disabled={status === "sender" || !navn.trim() || !epost.trim()}
          ariaBusy={status === "sender"}
        >
          Meld meg på
        </Button>
      </form>
    </section>
  );
};

export default PaameldingSkjema;
