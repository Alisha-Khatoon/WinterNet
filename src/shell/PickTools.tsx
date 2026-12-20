// Above the map while a form needs a place: search for it, or use your location.
import { useEffect, useRef, useState } from 'react';
import { matchAreas } from '../modules/m3/areas';
import { note } from './data';
import type { Change } from './data';
import { findLocation, roughWarning } from './location';
import { Icon } from './look';
import { PlaceSearch } from './PlaceSearch';

const DELHI = { lat: 28.62, lng: 77.2 };

export function PickTools({ picked, onPick, notify }: {
  picked: { lat: number; lng: number } | null;
  onPick: (lat: number, lng: number) => void;
  notify: (c: Change) => void;
}) {
  const [name, setName] = useState('');
  const [locating, setLocating] = useState(false);
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);

  function locate() {
    cancel.current?.();
    setLocating(true);
    cancel.current = findLocation(
      (at, accuracyM) => {
        setLocating(false);
        setName('My location');
        onPick(at.lat, at.lng);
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
        value={name}
        label="Search a place"
        placeholder="Search a place"
        words={{ searching: 'Searching…', none: 'No place found. Check the spelling or tap the map.', failed: 'Could not search just now. Tap the map instead.' }}
        instant={(text) => matchAreas(text, false)}
        near={picked ?? DELHI}
        onPick={(p) => {
          cancel.current?.(); // a location answer still on its way must not undo this choice
          setLocating(false);
          setName(p.name);
          onPick(p.lat, p.lng);
        }}
      />
      <button className="round blue" aria-label={locating ? 'Finding you…' : 'Use my location'} title="Use my location" disabled={locating} onClick={locate}>
        <Icon name="target" size={22} />
      </button>
    </div>
  );
}
