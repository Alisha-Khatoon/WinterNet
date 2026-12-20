// Above the map: search a place or use your location. While a form needs a
// place this picks it. For a volunteer it says where they are (`at`): the dot
// on the map can be dragged, and × forgets it. Otherwise it only moves the map.
import { useEffect, useRef, useState } from 'react';
import { matchAreas } from '../modules/m3/areas';
import { note } from './data';
import type { Change } from './data';
import { findLocation, reversePlace, roughWarning } from './location';
import { Icon } from './look';
import { PlaceSearch } from './PlaceSearch';

type Spot = { lat: number; lng: number };
const DELHI = { lat: 28.62, lng: 77.2 };
const keyOf = (p: Spot) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;

export function PickTools({ picked, at, onPick, onLocate, onClear, label = 'Search a place', notify }: {
  picked: Spot | null;
  /** The place the box names, when it is kept outside and can change there (a dragged dot). */
  at?: Spot | null;
  onPick: (lat: number, lng: number) => void;
  /** Where "Use my location" goes, when it is not a pick. */
  onLocate?: (at: Spot) => void;
  /** Shows × in the box. */
  onClear?: () => void;
  label?: string;
  notify: (c: Change) => void;
}) {
  const [name, setName] = useState('');
  /** The name of the spot this box chose itself, so it is not looked up again. */
  const [chosen, setChosen] = useState<{ key: string; name: string } | null>(null);
  /** The name looked up for a spot chosen on the map. */
  const [found, setFound] = useState<{ key: string; name: string | null } | null>(null);
  const [locating, setLocating] = useState(false);
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);

  const atKey = at ? keyOf(at) : '';
  const ownName = chosen !== null && chosen.key === atKey;
  const lat = at?.lat;
  const lng = at?.lng;
  useEffect(() => {
    if (lat === undefined || lng === undefined || ownName) return;
    let live = true;
    void reversePlace(lat, lng).then((n) => live && setFound({ key: keyOf({ lat, lng }), name: n }));
    return () => {
      live = false;
    };
  }, [lat, lng, ownName]);

  const shown =
    at === undefined ? name : !at ? '' : ownName ? chosen.name : found?.key === atKey ? (found.name ?? 'Pinned on the map') : 'Finding the place…';

  function choose(spot: Spot, called: string, how: 'pick' | 'locate') {
    setName(called);
    setChosen({ key: keyOf(spot), name: called });
    if (how === 'locate' && onLocate) onLocate(spot);
    else onPick(spot.lat, spot.lng);
  }

  function locate() {
    cancel.current?.();
    setLocating(true);
    cancel.current = findLocation(
      (spot, accuracyM) => {
        setLocating(false);
        choose(spot, 'My location', 'locate');
        const rough = roughWarning(accuracyM);
        if (rough) notify(note(false, rough));
      },
      () => {
        setLocating(false);
        notify(note(false, 'Could not get your location. Search for the place or tap the map.'));
      },
    );
  }

  return (
    <div className="pick-tools">
      <PlaceSearch
        value={shown}
        label={label}
        placeholder={label}
        words={{ searching: 'Searching…', none: 'No place found. Check the spelling or tap the map.', failed: 'Could not search just now. Tap the map instead.' }}
        instant={(text) => matchAreas(text, false)}
        near={picked ?? DELHI}
        onClear={
          onClear &&
          (() => {
            cancel.current?.();
            setLocating(false);
            setName('');
            setChosen(null);
            onClear();
          })
        }
        onPick={(p) => {
          cancel.current?.(); // a location answer still on its way must not undo this choice
          setLocating(false);
          choose({ lat: p.lat, lng: p.lng }, p.name, 'pick');
        }}
      />
      <button className="round blue" aria-label={locating ? 'Finding you…' : 'Use my location'} title="Use my location" disabled={locating} onClick={locate}>
        <Icon name="target" size={22} />
      </button>
    </div>
  );
}
