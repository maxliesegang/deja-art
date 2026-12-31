import { useState } from "react";
import { Button } from "react-aria-components";
import { syncVisited } from "../services/sync";
import { clearCache, clearEverything } from "../storage/db";
import { Confirm, Notice, PageHead } from "./components";
import { useApp } from "./context";
import { InstallInfo } from "./Hints";
import { LanguageChoice } from "./LanguageChoice";

export function MorePage() {
  const { t } = useApp();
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

        <section>
          <h2>{t.hints.installTitle}</h2>
          <InstallInfo />
        </section>

        <section>
          <h2>{t.more.privacy}</h2>
          {t.more.privacyText.map((text) => <p key={text}>{text}</p>)}
        </section>

        <section>
          <h2>{t.more.data}</h2>
          <p>{t.more.dataText}</p>
        </section>

        <section>
          <h2>{t.more.storage}</h2>
          <div className="option">
            <p>{t.more.clearCacheText}</p>
            <Button className="button" onPress={() =>
              void clearCache().then(() => {
                setMessage(t.more.cacheCleared);
                // The search needs the visited exhibitions again.
                syncVisited().catch(() => undefined);
              })}>
              {t.more.clearCache}
            </Button>
          </div>
          <div className="option">
            <p>{t.more.clearAllText}</p>
            <Button className="button danger" onPress={() => setConfirming(true)}>{t.more.clearAll}</Button>
          </div>
          {message && <Notice>{message}</Notice>}
        </section>
      </div>

      <Confirm
        isOpen={confirming}
        title={t.more.clearAllTitle}
        text={t.more.clearAllText}
        onClose={() => setConfirming(false)}
        onConfirm={() => void clearEverything().then(() => setMessage(t.more.allCleared))}
      />
    </>
  );
}
