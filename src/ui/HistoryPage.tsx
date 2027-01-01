import { DownloadSimpleIcon, PlusIcon, UploadSimpleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Button, FileTrigger } from "react-aria-components";
import { createBackup, parseBackup } from "../domain/backup";
import { todayIso } from "../domain/fuzzyDate";
import { sortVisits } from "../domain/sightings";
import type { Visit } from "../domain/types";
import { saveFile } from "../services/device";
import { syncVisited } from "../services/sync";
import { importVisits } from "../storage/db";
import { EditButton, EmptyState, Loading, Notice, PageHead, SectionTitle, Sticker } from "./components";
import { useApp } from "./context";
import { paths } from "./router";
import { EditVisit } from "./VisitDialog";

export function HistoryPage() {
  const { t, format, library } = useApp();
  const [editing, setEditing] = useState<Visit | null>(null);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const visits = library ? sortVisits(library.visits, library.exhibitions) : [];

  const exportVisits = async () => {
    const backup = createBackup(visits, new Date().toISOString());
    await saveFile(`exhibition-visits-${todayIso()}.json`, JSON.stringify(backup, null, 2));
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const result = parseBackup(await file.text());
      if (!result.ok) return setMessage({ tone: "error", text: t.history.importErrors[result.reason] });
      const { added, skipped } = await importVisits(result.visits);
      setMessage({ tone: "info", text: t.history.imported(added, skipped) });
      syncVisited().catch(() => undefined);
    } catch {
      setMessage({ tone: "error", text: t.unexpectedError });
    }
  };

  return (
    <>
      <PageHead tone="brand" title={t.history.title} action={visits.length > 0 && (
        <a className="button" href={paths.collect} aria-label={t.history.add}>
          <PlusIcon size={20} weight="bold" aria-hidden="true" /> {t.history.addShort}
        </a>
      )} />
      <div className="content">
        {!library && <Loading />}
        {library && visits.length === 0 && (
          <EmptyState>
            <p>{t.history.empty}</p>
            <a className="button primary" href={paths.collect}>
              <PlusIcon size={20} weight="bold" aria-hidden="true" /> {t.history.add}
            </a>
          </EmptyState>
        )}
        {visits.length > 0 && (
          <ul className="rows history">
            {visits.map((visit) => {
              const { title, venue, date } = format.visit(visit, library);
              return (
                <li key={visit.id} className="visit">
                  <a className="row" href={paths.exhibition(visit.exhibitionId)}>
                    <Sticker id={visit.exhibitionId} date={visit.date} large />
                    <span className="row-text">
                      <span className="row-title">{title}</span>
                      {venue && <span>{venue}</span>}
                      <span className="muted">{date}</span>
                    </span>
                  </a>
                  <EditButton label={title} onPress={() => setEditing(visit)} />
                </li>
              );
            })}
          </ul>
        )}

        {library && (
          <section className="result" data-backup tabIndex={-1}>
            <SectionTitle>{t.history.backup}</SectionTitle>
            <p>{t.history.backupText}</p>
            <div className="actions">
              {visits.length > 0 && (
                <Button className="button" onPress={() => void exportVisits()}>
                  <DownloadSimpleIcon size={20} aria-hidden="true" /> {t.history.export}
                </Button>
              )}
              <FileTrigger
                acceptedFileTypes={["application/json", ".json"]}
                onSelect={(files) => void importFile(files?.[0])}
              >
                <Button className="button">
                  <UploadSimpleIcon size={20} aria-hidden="true" /> {t.history.import}
                </Button>
              </FileTrigger>
            </div>
            {message && <Notice tone={message.tone}>{message.text}</Notice>}
          </section>
        )}
      </div>
      {editing && <EditVisit visit={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
