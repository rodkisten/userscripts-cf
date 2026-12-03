import type { XEntity } from "@/userscripts/x2/shared/api/types.js";
import { entityDisplay } from "@/userscripts/x2/shared/api/entity-display.js";
import styles from "@/userscripts/x2/lists/styles.module.css";

export function EntityCard({ item }: { item: XEntity }) {
  const view = entityDisplay(item);
  const href =
    item.kind === "user"
      ? "/i/user/" + encodeURIComponent(item.id)
      : "/i/web/status/" + encodeURIComponent(item.id);
  return (
    <article className={styles.entityCard}>
      {view.avatar && (
        <img className={styles.avatar} src={view.avatar} alt="" loading="lazy" referrerPolicy="no-referrer" />
      )}
      <div className={styles.entityBody}>
        {view.repost && <span className={styles.muted}>Repost</span>}
        <a className={styles.listName} href={href}>
          {view.name || view.handle || "Abrir no X"}
        </a>
        {view.handle && <span className={styles.muted}> @{view.handle}</span>}
        {view.body && <p className={styles.tweetText}>{view.body}</p>}
        {view.media.length > 0 && (
          <div className={styles.mediaGrid}>
            {view.media.map((media, index) =>
              media.video ? (
                <video
                  key={index}
                  src={media.video}
                  poster={media.image || undefined}
                  controls
                  playsInline
                  preload="none"
                />
              ) : (
                <img
                  key={index}
                  src={media.image}
                  alt={media.alt || "Mídia do tweet"}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                />
              ),
            )}
          </div>
        )}
        {item.kind === "tweet" && (
          <a className={styles.muted} href={href}>
            Abrir publicação{view.date && " · " + view.date}
          </a>
        )}
      </div>
    </article>
  );
}
