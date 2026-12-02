// Growth managers' brands (Tomer, 2 Dec 2026: Efi & Roei run Clearstep, Levitas, Blurr and Biomella — "like Anton and
// Tom's growth view but filters first the 4 brands"). An admin sets a person's brands in Users (studio_brands); their
// Growth pages open filtered to them, and one switch shows every brand. Not a permission — a starting point.
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';

// The Studio's brands and Monday's Brands-column colours (same list as backend lib/studio/brand.js)
export const STUDIO_BRANDS = [
  { name: 'Particle', color: '#579bfc' },
  { name: 'Ashford', color: '#fdab3d' },
  { name: 'Clearstep', color: '#00c875' },
  { name: 'Levitas', color: '#9d50dd' },
  { name: 'Biomella', color: '#037f4c' },
  { name: 'Blurr', color: '#a1e3f6' },
];
const colorOf = (name) => STUDIO_BRANDS.find(b => b.name === name)?.color || '#c4c4c4';
const ALL_KEY = 'cp_growth_all_brands';

const Ctx = createContext({ mine: [], all: true, setAll: () => {}, active: null, inScope: () => true });
export const useGrowthScope = () => useContext(Ctx);

/** The scope state — GrowthShell owns it, so every Growth page shares it. */
export function useScopeState() {
  const { user } = useAuth();
  const mine = useMemo(() => (Array.isArray(user?.studio_brands) ? user.studio_brands.filter(Boolean) : []), [user?.studio_brands]);
  const [all, setAllState] = useState(() => { try { return localStorage.getItem(ALL_KEY) === '1'; } catch { return false; } });
  const setAll = useCallback((v) => { setAllState(v); try { localStorage.setItem(ALL_KEY, v ? '1' : '0'); } catch { /* private window */ } }, []);
  const active = !all && mine.length ? mine : null;   // null = every brand
  const inScope = useCallback((it) => !active || active.includes(it?.brand?.label), [active]);
  return useMemo(() => ({ mine, all: all || !mine.length, setAll, active, inScope }), [mine, all, setAll, active, inScope]);
}
export const GrowthScopeProvider = Ctx.Provider;

/** "Your brands · All brands" — shown only to people with brands set. */
export function BrandScopeBar() {
  const { mine, all, setAll } = useGrowthScope();
  const { isBrand } = useAuth();
  if (!mine.length || isBrand) return null;   // brand partners only ever see their brands — nothing to switch
  return (
    <div className="flex items-center rounded-xl border border-gray-200 bg-white p-0.5" role="group" aria-label="Which brands to show">
      <button type="button" onClick={() => setAll(false)} aria-pressed={!all} title={`Only ${mine.join(', ')}`}
        className={`flex min-h-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-2.5 py-1.5 text-xs font-semibold transition-colors ${!all ? 'bg-[#030b2e] text-white' : 'text-gray-600 hover:bg-gray-100'}`}>
        <span className="flex -space-x-1">{mine.map(b => <span key={b} className="h-2.5 w-2.5 rounded-full ring-2" style={{ background: colorOf(b), '--tw-ring-color': !all ? '#030b2e' : '#fff' }} />)}</span>
        <span className="hidden sm:inline">{mine.length > 3 ? 'Your brands' : mine.join(' · ')}</span><span className="sm:hidden">Mine</span>
      </button>
      <button type="button" onClick={() => setAll(true)} aria-pressed={all}
        className={`min-h-0 whitespace-nowrap rounded-[10px] px-2.5 py-1.5 text-xs font-semibold transition-colors ${all ? 'bg-[#030b2e] text-white' : 'text-gray-600 hover:bg-gray-100'}`}>
        All brands
      </button>
    </div>
  );
}

/** The brands line under a page title: "Clearstep · Levitas · Blurr · Biomella" with their colours. */
export function BrandDots({ brands }) {
  if (!brands?.length) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      {brands.map(b => (
        <span key={b} className="inline-flex items-center gap-1 text-xs font-semibold text-gray-600">
          <span className="h-2 w-2 rounded-full" style={{ background: colorOf(b) }} />{b}
        </span>
      ))}
    </span>
  );
}

/** The CP brands a growth manager needs: Particle (the studio lives there) + Biomella / Blurr for their TV Productions. */
export function cpBrandsFor(studioBrands = []) {
  return ['particle', ...(studioBrands.includes('Biomella') ? ['biomella'] : []), ...(studioBrands.includes('Blurr') ? ['blurr'] : [])];
}

/** Admin pickers (Users, Invites): toggle chips for the studio brands. value / onChange: label arrays. */
export function StudioBrandPicker({ value = [], onChange, disabled = false, compact = false }) {
  const toggle = (name) => onChange(value.includes(name) ? value.filter(x => x !== name) : STUDIO_BRANDS.map(b => b.name).filter(n => n === name || value.includes(n)));
  return (
    <div className="flex flex-wrap gap-1.5">
      {STUDIO_BRANDS.map(b => {
        const on = value.includes(b.name);
        return (
          <button key={b.name} type="button" disabled={disabled} onClick={() => toggle(b.name)} aria-pressed={on}
            className={`flex min-h-0 items-center gap-1.5 rounded-full border font-semibold transition-colors disabled:opacity-50 ${compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2.5 py-1 text-xs'} ${on ? 'border-[#030b2e] bg-[#030b2e] text-white' : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'}`}>
            <span className="h-2 w-2 rounded-full" style={{ background: b.color }} />{b.name}
          </button>
        );
      })}
    </div>
  );
}
