// app/components/MapShops.tsx
"use client";

import { MapContainer, TileLayer, Marker, Popup, useMap } from "react-leaflet";
import { useEffect, useMemo } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

type Shop = {
  id?: string;
  name: string;
  lat?: number;
  lon?: number; // some sources use lon
  lng?: number; // some sources use lng
  address?: string;
  phone?: string;
  email?: string;
  website?: string;
  contactFormUrl?: string;
  emailSourceUrl?: string;
};

type Props = {
  center: { lat?: number; lon?: number; lng?: number }; // accept either
  shops: Shop[];
  onToggleEmail?: (email?: string) => void;
  selectedEmails?: string[];
};

function hasNumber(n: any) {
  return Number.isFinite(Number(n));
}
function getLng(o: { lng?: number; lon?: number }) {
  const lng = hasNumber(o.lng) ? Number(o.lng) : hasNumber(o.lon) ? Number(o.lon) : NaN;
  return lng;
}
function isZeroish(lat?: number, lng?: number) {
  const a = Number(lat),
    b = Number(lng);
  return Math.abs(a) < 1e-6 && Math.abs(b) < 1e-6;
}

// emoji pin
function makeIcon(selected: boolean) {
  return L.divIcon({
    className: "ae-shop-pin",
    html: `<div class="pin${selected ? " sel" : ""}">${selected ? "✉️" : "🚗"}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 30],
    popupAnchor: [0, -26],
  });
}

// Fit to all pins when shops change
function FitToPins({ shops }: { shops: { lat: number; lng: number }[] }) {
  const map = useMap();
  useEffect(() => {
    if (!shops.length) return;
    if (shops.length === 1) {
      map.setView([shops[0].lat, shops[0].lng], 14);
      return;
    }
    const bounds = L.latLngBounds(shops.map((s) => [s.lat, s.lng] as [number, number]));
    map.fitBounds(bounds, { padding: [24, 24] });
  }, [shops, map]);
  return null;
}

// Recenter only when we have a valid (non 0,0) center and no pins yet
function Recenter({ center }: { center: [number, number] }) {
  const map = useMap();
  useEffect(() => {
    map.setView(center);
  }, [center[0], center[1], map]);
  return null;
}

export default function MapShops({
  center,
  shops,
  onToggleEmail,
  selectedEmails = [],
}: Props) {
  // visible shops = any shop with valid lat + (lng|lon)
  const visibleShops = useMemo(() => {
    return (shops || [])
      .map((s) => {
        const lng = getLng(s as any);
        return hasNumber(s.lat) && hasNumber(lng)
          ? { ...s, lat: Number(s.lat), lng }
          : null;
      })
      .filter(Boolean) as (Shop & { lat: number; lng: number })[];
  }, [shops]);

  // starting center (ignore 0,0 from backend)
  const statedLng = getLng(center as any);
  const startCenter: [number, number] = useMemo(() => {
    if (hasNumber(center?.lat) && hasNumber(statedLng) && !isZeroish(center?.lat, statedLng)) {
      return [Number(center!.lat), statedLng];
    }
    if (visibleShops.length) {
      return [visibleShops[0].lat, visibleShops[0].lng];
    }
    // fallback: Montreal so you see a map even with no pins or center
    return [45.5017, -73.5673];
  }, [center?.lat, statedLng, visibleShops]);

  return (
    <div>
      {/* Legend */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          gap: 8,
          alignItems: "center",
          marginBottom: 8,
          fontSize: 13,
          color: "var(--muted)",
        }}
      >
        <div>
          Tap a pin <span style={{ fontSize: 16 }}>🚗</span>, then check{" "}
          <span style={{ fontSize: 16 }}>✉️</span> to add recipient.
        </div>
        <div>
          Selected: <b>{selectedEmails.length}</b>
        </div>
      </div>

      <MapContainer
        center={startCenter}
        zoom={12}
        style={{ height: 300, width: "100%" }}
        scrollWheelZoom={false}
      >
        {visibleShops.length > 0 ? (
          <FitToPins shops={visibleShops.map((s) => ({ lat: s.lat!, lng: (s as any).lng! }))} />
        ) : (
          !isZeroish(startCenter[0], startCenter[1]) && <Recenter center={startCenter} />
        )}

        <TileLayer
          attribution="&copy; OpenStreetMap"
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        {visibleShops.map((s, idx) => {
          const isSelected = !!(s.email && selectedEmails.includes(s.email!));
          return (
            <Marker
              key={s.id ?? `${s.name}-${idx}`}
              position={[s.lat!, (s as any).lng!]}
              icon={makeIcon(isSelected)}
            >
              <Popup>
                <div style={{ maxWidth: 280 }}>
                  <div style={{ fontSize: 16, fontWeight: 800 }}>{s.name}</div>
                  {s.address && (
                    <div style={{ fontSize: 12, opacity: 0.9, marginTop: 2 }}>{s.address}</div>
                  )}
                  {s.phone && <div style={{ fontSize: 13, marginTop: 6 }}>📞 {s.phone}</div>}

{/* Guessed emails from website domain (if no direct email) */}
{!s.email && Array.isArray((s as any).guessedEmails) && (s as any).guessedEmails.length > 0 && (
  <div
    style={{
      marginTop: 10,
      padding: "8px 10px",
      background: "#0a1016",
      border: "1px solid var(--edge)",
      borderRadius: 10,
    }}
  >
    <div style={{ fontWeight: 700, marginBottom: 6 }}>Guessed emails</div>
    {(s as any).guessedEmails.slice(0, 4).map((g: string) => {
      const sel = selectedEmails.includes(g);
      return (
        <label key={g} style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer", fontSize: 13 }}>
          <input type="checkbox" checked={sel} onChange={() => onToggleEmail?.(g)} />
          {g}
        </label>
      );
    })}
    {(s as any).guessedEmails.length > 4 && (
      <div style={{ fontSize: 12, opacity: 0.8, marginTop: 4 }}>
        + {(s as any).guessedEmails.length - 4} more guesses (use “Add all guessed”)
      </div>
    )}
  </div>
)}

                  {/* Email selection if present */}
                  {s.email && (
                    <div
                      style={{
                        marginTop: 10,
                        padding: "8px 10px",
                        background: "#0a1016",
                        border: "1px solid var(--edge)",
                        borderRadius: 10,
                      }}
                    >
                      <label
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          cursor: "pointer",
                          fontWeight: 700,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => onToggleEmail?.(s.email!)}
                        />
                        ✉️ Select email
                      </label>
                      <div
                        style={{
                          fontSize: 13,
                          marginTop: 6,
                          wordBreak: "break-all",
                        }}
                      >
                        {s.email}
                        {s.emailSourceUrl && (
                          <>
                            {" "}
                            <a
                              href={s.emailSourceUrl}
                              target="_blank"
                              rel="noreferrer"
                              style={{ fontSize: 12 }}
                            >
                              (source)
                            </a>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                    {/* Guessed emails (built from website domain) */}
{Array.isArray((s as any).guessedEmails) && (s as any).guessedEmails.length > 0 && (
  <div
    style={{
      marginTop: 10,
      padding: "8px 10px",
      background: "#0a1016",
      border: "1px solid var(--edge)",
      borderRadius: 10,
    }}
  >
    <div style={{ fontWeight: 700, marginBottom: 6 }}>Guessed emails</div>

    <div style={{ maxHeight: 120, overflow: "auto", display: "grid", gap: 6 }}>
      {(s as any).guessedEmails.map((g: string) => {
        const checked = selectedEmails.includes(g);
        return (
          <label key={g} style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
            <input type="checkbox" checked={checked} onChange={() => onToggleEmail?.(g)} />
            <span style={{ fontSize: 13, wordBreak: "break-all" }}>{g}</span>
          </label>
        );
      })}
    </div>

    <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
      <button
        className="ae-btn ae-btn--tiny"
        onClick={() => (s as any).guessedEmails.forEach((g: string) => onToggleEmail?.(g))}
      >
        Add all
      </button>
      <button
        className="ae-btn ae-btn--tiny ae-btn--ghost"
        onClick={() =>
          (s as any).guessedEmails.forEach((g: string) =>
            selectedEmails.includes(g) && onToggleEmail?.(g)
          )
        }
      >
        Remove all
      </button>
    </div>
  </div>
)}

                  {/* Contact form / website if no email */}
                  {!s.email && s.contactFormUrl && (
                    <div style={{ marginTop: 10 }}>
                      <a
                        className="ae-btn ae-btn--tiny ae-btn--neutral"
                        href={s.contactFormUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        📝 Open contact form
                      </a>
                    </div>
                  )}

                  {s.website && (
                    <div style={{ marginTop: 8 }}>
                      <a href={s.website} target="_blank" rel="noreferrer">
                        Website
                      </a>
                    </div>
                  )}
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>

      {visibleShops.length === 0 && (
        <div className="ae-muted" style={{ marginTop: 8 }}>
          No shops returned with coordinates. Try running the search again or by city.
        </div>
      )}

      <style jsx>{`
        :global(.leaflet-container) {
          border-radius: 12px;
        }
        :global(.ae-shop-pin .pin) {
          width: 28px;
          height: 28px;
          line-height: 28px;
          text-align: center;
          border-radius: 50%;
          background: #0a1118;
          border: 2px solid var(--edge);
          box-shadow: 0 6px 14px rgba(0, 0, 0, 0.35);
          transform: translateY(-2px);
          font-size: 16px;
        }
        :global(.ae-shop-pin .pin.sel) {
          background: rgba(18, 209, 166, 0.18);
          border-color: rgba(18, 209, 166, 0.55);
        }
      `}</style>
    </div>
  );
}
