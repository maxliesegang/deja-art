import { Button } from "react-aria-components";
import { NEARBY_RADII_KM } from "../config";
import { Loading, MoreList, Notice, PageHead, PlaceRow, SectionTitle } from "./components";
import { useApp } from "./context";
import { ExhibitionRows } from "./ExhibitionList";
import { paths } from "./router";

/** Running exhibitions first: whoever looks here is usually standing in one. */
export function NearbyPage() {
  const { t } = useApp();
  return (
    <>
      <PageHead back tone="brand" title={t.nearby.title} />
      <div className="content"><Results /></div>
    </>
  );
}

function Results() {
  const { t, format, nearby } = useApp();
  const { task, radius, locationError, locate } = nearby;
  const search = <a className="button" href={paths.exhibitions} data-focus="search">{t.search.findExhibition}</a>;

  if (task.state === "idle") {
    return (
      <>
        {locationError && <Notice tone="error">{t.nearby[locationError]}</Notice>}
        <p>{t.nearby.explain}</p>
        <div className="actions">
          <Button className="button primary" onPress={() => locate(radius)}>{t.nearby.use}</Button>
          {search}
        </div>
      </>
    );
  }
  if (task.state === "running") return <Loading>{t.nearby.locating}</Loading>;
  if (task.state === "failed") {
    return <Notice tone="error" onRetry={() => locate(radius)}>{format.error(task.error)}</Notice>;
  }

  const { running, venues } = task.value;
  const distances = new Map(running.map(({ id, distanceKm }) => [id, distanceKm]));
  const distance = (km: number) => <strong className="distance">{format.distance(km)}</strong>;
  const wider = NEARBY_RADII_KM.find((km) => km > radius);
  return (
    <>
      {running.length > 0 && (
        <section>
          <SectionTitle count={running.length}>{t.exhibitions.phases.running}</SectionTitle>
          <ExhibitionRows items={running} name="running" end={({ id }) => distance(distances.get(id) ?? 0)} />
        </section>
      )}
      {venues.length === 0 ? <p>{t.nearby.none(radius)}</p> : (
        <section>
          <SectionTitle>{t.nearby.within(radius)}</SectionTitle>
          {running.length === 0 && <p className="muted">{t.nearby.noneRunning}</p>}
          <MoreList className="rows" items={venues} name={`venues ${radius}`} step={15}>
            {(venue) => (
              <li key={venue.id}>
                <PlaceRow
                  href={paths.place("museum", venue.id)}
                  title={format.name(venue)}
                  detail={t.nearby.count(venue.exhibitionCount)}
                  end={distance(venue.distanceKm)}
                />
              </li>
            )}
          </MoreList>
        </section>
      )}
      <div className="actions">
        {wider && <Button className="button" onPress={() => locate(wider)}>{t.nearby.wider(wider)}</Button>}
        {search}
      </div>
    </>
  );
}
