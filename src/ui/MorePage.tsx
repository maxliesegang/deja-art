import { useState } from "react";
import { Button } from "react-aria-components";
import { WIKIDATA_URL } from "../config";
import { syncVisited } from "../services/sync";
import { clearCache, clearEverything } from "../storage/db";
import { Confirm, ExternalLink, Notice, PageHead } from "./components";
import { useApp } from "./context";
import { InstallInfo, isInstalled } from "./Hints";
import { LanguageChoice } from "./LanguageChoice";
import { paths } from "./router";

export function MorePage() {
  const { t, settings, update } = useApp();
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  return (
    <>
      <PageHead tone="brand" title={t.more.title} />
      <div className="content">
        <section>
          <h2>{t.more.language}</h2>
          <LanguageChoice className="button" />
        </section>

        {!isInstalled() && (
          <section>
            <h2>{t.hints.installTitle}</h2>
            <InstallInfo />
          </section>
        )}

        <section>
          <h2>{t.more.data}</h2>
          <p>{t.more.dataText}</p>
          <p className="links"><ExternalLink href={WIKIDATA_URL}>Wikidata</ExternalLink></p>
        </section>

        <section>
          <h2>{t.more.storage}</h2>
          <div className="option">
            <Button className="button" onPress={() =>
              void clearCache().then(() => {
                setMessage(t.more.cacheCleared);
                // The search needs the visited exhibitions again.
                syncVisited().catch(() => undefined);
              })}>
              {t.more.clearCache}
            </Button>
            <p className="note">{t.more.clearCacheText}</p>
          </div>
          {settings.rememberLocation && (
            <div className="option">
              <Button className="button" onPress={() => {
                update({ rememberLocation: null, location: null });
                setMessage(t.more.locationForgotten);
              }}>
                {t.more.forgetLocation}
              </Button>
              <p className="note">{t.more.forgetLocationText}</p>
            </div>
          )}
          <div className="option">
            <div className="actions">
              <Button className="button danger" onPress={() => setConfirming(true)}>{t.more.clearAll}</Button>
              <a href={paths.history} data-focus="backup">{t.hints.exportButton}</a>
            </div>
            <p className="note">{t.more.clearAllText}</p>
          </div>
          {message && <Notice>{message}</Notice>}
        </section>

        <section>
          <h2>{t.more.privacy}</h2>
          {t.more.privacyText.map((text) => <p key={text}>{text}</p>)}
        </section>
      </div>

      <Confirm
        isOpen={confirming}
        title={t.more.clearAllTitle}
        text={t.more.clearAllText}
        onClose={() => setConfirming(false)}
        onConfirm={() => void clearEverything().then(() => {
          update({ rememberLocation: null, location: null, pushedBack: [] });
          setMessage(t.more.allCleared);
        })}
      />
    </>
  );
}
