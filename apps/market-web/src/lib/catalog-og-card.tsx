/**
 * The 1200×630 picture chats show for a catalog link. Colours are the store app's
 * (--ink, --green, --paper, --saffron). Text uses Pretendard so Cyrillic, Uzbek and Korean draw.
 * Satori only understands a slice of CSS; this stays on flex, size and colour.
 */

export interface OgCardProps {
  /** "Smart Catalog of {name}", or "Haydar" when the link is not a live catalog. */
  headline: string;
  /** Product count and categories, or the generic sentence. */
  detail: string;
  /** Shown when the organization has no logo. Null on the generic card. */
  monogram: string | null;
  /** Data URL of the organization logo, already fetched. */
  logo: string | null;
  /** Data URLs of product pictures, promoted ones first. */
  photos: string[];
  /** Data URL of the Haydar mark. */
  mark: string | null;
}

const INK = '#101828';
const MUTED = '#5d6b82';
const BRAND = '#2456e6';
const SAFFRON = '#b7791f';
const PAPER = '#f4f6fb';

function titleSize(headline: string): number {
  if (headline.length > 48) return 40;
  if (headline.length > 32) return 48;
  return 56;
}

function PhotoBoard({ photos }: { photos: string[] }) {
  const cols = photos.length >= 5 ? 3 : 2;
  const tile = cols === 3 ? 156 : 220;
  const boardW = tile * cols + 14 * (cols - 1);
  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        width: boardW,
        gap: 14,
      }}
    >
      {photos.map((src) => (
        <div
          key={src}
          style={{
            width: tile,
            height: tile,
            borderRadius: 22,
            overflow: 'hidden',
            display: 'flex',
            background: '#ffffff',
            border: '4px solid #ffffff',
          }}
        >
          {/* Satori draws <img>; next/image does not run here. */}
          <img src={src} width={tile - 8} height={tile - 8} alt="" style={{ objectFit: 'cover' }} />
        </div>
      ))}
    </div>
  );
}

function Mark({ mark }: { mark: string | null }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center' }}>
      {mark ? (
        <img src={mark} width={64} height={48} alt="" />
      ) : (
        <div
          style={{
            width: 36,
            height: 36,
            borderRadius: 10,
            background: BRAND,
            color: '#ffffff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 20,
            fontWeight: 700,
          }}
        >
          H
        </div>
      )}
      <div
        style={{
          marginLeft: 12,
          fontSize: 18,
          fontWeight: 700,
          letterSpacing: 3,
          color: BRAND,
        }}
      >
        HAYDAR
      </div>
    </div>
  );
}

export function CatalogOgCard({ headline, detail, monogram, logo, photos, mark }: OgCardProps) {
  const hasPhotos = photos.length > 0;
  return (
    <div
      style={{
        width: 1200,
        height: 630,
        display: 'flex',
        background: PAPER,
        backgroundImage: 'linear-gradient(145deg, #f7f8fc 0%, #e7edff 70%, #f8f1e4 100%)',
        fontFamily: 'Pretendard',
        color: INK,
      }}
    >
      <div style={{ width: 12, height: 630, background: BRAND, display: 'flex' }} />
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          width: hasPhotos ? 548 : 1120,
          padding: '52px 44px 44px 44px',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', marginBottom: 28 }}>
            {logo ? (
              <div
                style={{
                  width: 92,
                  height: 92,
                  borderRadius: 46,
                  overflow: 'hidden',
                  display: 'flex',
                  background: '#ffffff',
                  border: '1px solid #e6e9f0',
                }}
              >
                <img src={logo} width={92} height={92} alt="" style={{ objectFit: 'cover' }} />
              </div>
            ) : monogram ? (
              <div
                style={{
                  width: 92,
                  height: 92,
                  borderRadius: 46,
                  background: BRAND,
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: monogram.length > 2 ? 28 : 34,
                  fontWeight: 700,
                }}
              >
                {monogram}
              </div>
            ) : null}
          </div>
          <div
            style={{
              fontSize: titleSize(headline),
              fontWeight: 700,
              lineHeight: 1.12,
              letterSpacing: -1,
              color: INK,
            }}
          >
            {headline}
          </div>
          <div
            style={{
              width: 56,
              height: 5,
              borderRadius: 3,
              background: SAFFRON,
              marginTop: 22,
              display: 'flex',
            }}
          />
          <div style={{ marginTop: 20, fontSize: 26, lineHeight: 1.35, color: MUTED }}>
            {detail}
          </div>
        </div>
        <Mark mark={mark} />
      </div>
      {hasPhotos ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 640,
            height: 630,
          }}
        >
          <PhotoBoard photos={photos} />
        </div>
      ) : null}
    </div>
  );
}
