import { useState, useEffect } from 'react';
import { supabase } from './supabaseClient';
import * as XLSX from 'xlsx';

const GENERATION_SERVICE_URL = import.meta.env.VITE_GENERATION_SERVICE_URL;

// ---------------------------------------------------------------------
// Brand theme, lifted directly from amiyapublishing.com's own CSS
// variables (--terra, --cream, etc.) and Google Fonts import (Comfortaa
// for headings/buttons, Nunito for body text), so the dashboard matches
// the storefront instead of looking like a generic admin tool.
// ---------------------------------------------------------------------
const THEME = {
  terra: '#D4845A',
  terraDeep: '#B8673D',
  terraLight: '#F0B48A',
  cream: '#FDF6EE',
  cream2: '#FBF0E2',
  warm: '#F5E6D0',
  text: '#3D2B1F',
  textMid: '#6B4C38',
  textSoft: '#A07858',
  gold: '#D4A843',
  danger: '#C0533A',
  shadow: 'rgba(61,43,31,0.10)',
  shadowDeep: 'rgba(61,43,31,0.20)',
  border: 'rgba(212,132,90,0.18)',
};

const heading = { fontFamily: "'Comfortaa', cursive", fontWeight: 700, color: THEME.text, margin: 0 };

const pageWrap = {
  minHeight: '100vh',
  background: 'linear-gradient(180deg,#FEF4EC 0%,#FDE8D8 10%,#FAE0CC 18%,#F8D4BC 26%,#F5C9A8 34%,#F2C4B0 42%,#F5C8C8 50%,#F2BEBE 58%,#EDB8C8 66%,#E8B4D4 74%,#DDB0D8 82%,#D4AFDC 90%,#CBAEE0 100%)',
  backgroundAttachment: 'fixed',
  fontFamily: "'Nunito', sans-serif",
  color: THEME.text,
  padding: '48px 24px 80px',
};

const card = {
  background: '#fff',
  borderRadius: 20,
  padding: 28,
  boxShadow: `0 4px 24px ${THEME.shadow}`,
  border: `1.5px solid ${THEME.border}`,
};

const inputStyle = {
  display: 'block', width: '100%', padding: '11px 14px', marginBottom: 14,
  borderRadius: 12, border: `1.5px solid ${THEME.border}`,
  fontFamily: "'Nunito', sans-serif", fontSize: 14, color: THEME.text,
  background: THEME.cream, boxSizing: 'border-box',
};

const labelStyle = { fontSize: 13, fontWeight: 600, color: THEME.textMid, marginBottom: 4, display: 'block' };

function buttonStyle(variant = 'primary', disabled = false) {
  const base = {
    fontFamily: "'Comfortaa', cursive", fontWeight: 700, fontSize: 13,
    padding: '11px 26px', borderRadius: 100, cursor: disabled ? 'default' : 'pointer',
    border: 'none', transition: 'all 0.15s', opacity: disabled ? 0.55 : 1,
  };
  if (variant === 'primary') {
    return { ...base, background: THEME.terra, color: '#fff', boxShadow: `0 6px 20px rgba(212,132,90,0.35)` };
  }
  if (variant === 'secondary') {
    return { ...base, background: '#fff', color: THEME.terra, border: `2px solid ${THEME.terra}` };
  }
  if (variant === 'danger') {
    return { ...base, background: 'transparent', color: THEME.danger, border: `1.5px solid rgba(192,83,58,0.4)`, padding: '9px 20px' };
  }
  if (variant === 'ghost') {
    return { ...base, background: 'transparent', color: THEME.textMid, boxShadow: 'none', padding: '9px 16px' };
  }
  return base;
}

function Button({ variant = 'primary', disabled, children, ...props }) {
  return (
    <button {...props} disabled={disabled} style={buttonStyle(variant, disabled)}>
      {children}
    </button>
  );
}

// 'generating' is a transient, auto-set status during book generation --
// it's not something an admin picks manually, so it's excluded from
// STATUS_VALUES (the manual dropdown) but still has a label for display
// in case an order gets stuck there (e.g. a crashed generation call).
const STATUS_VALUES = ['new', 'ready', 'sent_to_print', 'shipped', 'delivered'];
const STATUS_LABELS = {
  pending_payment: 'Pending payment',
  new: 'New',
  generating: 'Generating…',
  ready: 'Generated',
  sent_to_print: 'Sent to print',
  shipped: 'Shipped',
  delivered: 'Delivered',
};

function statusLabel(status) {
  return STATUS_LABELS[status] || status;
}

const STATUS_COLORS = {
  new: THEME.textSoft,
  generating: THEME.gold,
  ready: THEME.terra,
  sent_to_print: '#7A8FA6',
  shipped: '#6B9E78',
  delivered: '#4A8F5C',
};

// Status as a colored dropdown, so it can be changed straight from the
// order list. Clicks don't open the order.
function StatusSelect({ status, onChange, disabled }) {
  const color = STATUS_COLORS[status] || THEME.textSoft;
  return (
    <select
      value={status}
      disabled={disabled}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => onChange(e.target.value)}
      style={{
        fontFamily: "'Comfortaa', cursive", fontWeight: 700, fontSize: 11, letterSpacing: '0.03em',
        padding: '5px 10px', borderRadius: 100, border: `1.5px solid ${color}55`,
        background: `${color}1A`, color, cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.6 : 1,
      }}
    >
      {!STATUS_VALUES.includes(status) && <option value={status}>{statusLabel(status)}</option>}
      {STATUS_VALUES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
    </select>
  );
}

function StatusPill({ status }) {
  const color = STATUS_COLORS[status] || THEME.textSoft;
  return (
    <span style={{
      display: 'inline-block', fontFamily: "'Comfortaa', cursive", fontWeight: 700,
      fontSize: 11, letterSpacing: '0.03em', padding: '5px 14px', borderRadius: 100,
      background: `${color}1A`, color,
    }}>
      {statusLabel(status)}
    </span>
  );
}

// ── Edition: classic, or the New Year special edition in one of three
// cover colors. Shown as a tag on every New Year order so a book is never
// packed with the wrong cover.
const COVER_COLORS = { blue: '#1f3f8f', green: '#1e5a3c', red: '#a3161f' };
const COVER_COLOR_LABELS = { blue: 'Blue', green: 'Green', red: 'Red' };

function isNewYear(order) { return order.edition === 'new_year'; }
function editionProblem(order) {
  return isNewYear(order) && !COVER_COLORS[order.cover_color]
    ? 'New Year order has no cover color -- set it before generating.' : null;
}

function EditionTag({ order }) {
  if (!isNewYear(order)) return null;
  const color = COVER_COLORS[order.cover_color];
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6, fontFamily: "'Comfortaa', cursive", fontWeight: 700,
      fontSize: 11, padding: '4px 10px', borderRadius: 100, whiteSpace: 'nowrap',
      background: color ? `${color}1A` : `${THEME.danger}1A`, color: color || THEME.danger,
    }}>
      🎄 New Year · {color ? COVER_COLOR_LABELS[order.cover_color] : 'NO COLOR'}
      {color && <span style={{ width: 10, height: 10, borderRadius: '50%', background: color }} />}
    </span>
  );
}

// One-off replacement pages (front endpaper + whole ending spread) for a
// special order, e.g. a company order. The files live in Supabase Storage,
// bucket custom-pages/<set>/ -- see service/assembly/page_sets.py.
const COMPANY_PAGE_SET = 'company';

function PageSetSection({ order, onChanged }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const on = order.page_set === COMPANY_PAGE_SET;

  async function toggle() {
    setSaving(true);
    setError(null);
    const patch = { page_set: on ? null : COMPANY_PAGE_SET };
    const { error: err } = await supabase.from('orders').update(patch).eq('id', order.id);
    setSaving(false);
    if (err) { setError(err.message); return; }
    onChanged(patch);
  }

  return (
    <div style={{ margin: '0 0 8px' }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
        <input type="checkbox" checked={on} disabled={saving} onChange={toggle} />
        <strong style={{ color: THEME.textMid }}>Company pages</strong>
        <span style={{ fontSize: 12, color: THEME.textSoft }}>(company endpapers + last page)</span>
      </label>
      {order.page_set && order.page_set !== COMPANY_PAGE_SET && (
        <p style={{ fontSize: 12, color: THEME.textSoft, margin: '4px 0 0' }}>Page set: {order.page_set}</p>
      )}
      {order.print_pdf_url && (
        <p style={{ fontSize: 12, color: THEME.textSoft, margin: '4px 0 0' }}>
          Regenerate the book after changing this.
        </p>
      )}
      {error && <p style={{ fontSize: 12, color: THEME.danger, margin: '4px 0 0' }}>{error}</p>}
    </div>
  );
}

function EditionSection({ order, onChanged }) {
  const [editing, setEditing] = useState(false);
  const [edition, setEdition] = useState(order.edition || 'classic');
  const [color, setColor] = useState(order.cover_color || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  async function handleSave() {
    if (edition === 'new_year' && !color) { setError('Pick a cover color'); return; }
    setSaving(true);
    setError(null);
    const patch = { edition, cover_color: edition === 'new_year' ? color : null };
    const { error: err } = await supabase.from('orders').update(patch).eq('id', order.id);
    setSaving(false);
    if (err) { setError(err.message); return; }
    setEditing(false);
    onChanged(patch);
  }

  if (!editing) {
    return (
      <p style={{ margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <strong style={{ color: THEME.textMid }}>Edition:</strong>
        {isNewYear(order) ? <EditionTag order={order} /> : 'Classic'}
        <Button variant="ghost" onClick={() => {
          setEdition(order.edition || 'classic'); setColor(order.cover_color || ''); setEditing(true);
        }}>Edit</Button>
      </p>
    );
  }

  const selectStyle = { ...inputStyle, width: 'auto', marginBottom: 8, marginRight: 8, display: 'inline-block', padding: '7px 12px' };
  return (
    <div style={{ margin: '0 0 12px', padding: 14, borderRadius: 14, background: THEME.cream2, maxWidth: 400 }}>
      <label style={labelStyle}>Edition</label>
      <select style={selectStyle} value={edition} onChange={(e) => setEdition(e.target.value)}>
        <option value="classic">Classic</option>
        <option value="new_year">New Year</option>
      </select>
      {edition === 'new_year' && (
        <select style={selectStyle} value={color} onChange={(e) => setColor(e.target.value)}>
          <option value="">Cover color…</option>
          {Object.keys(COVER_COLORS).map((c) => <option key={c} value={c}>{COVER_COLOR_LABELS[c]}</option>)}
        </select>
      )}
      {order.print_pdf_url && (
        <p style={{ fontSize: 12, color: THEME.danger, margin: '0 0 8px' }}>
          Regenerate the book and cover after changing this.
        </p>
      )}
      {error && <p style={{ fontSize: 12, color: THEME.danger, margin: '0 0 8px' }}>{error}</p>}
      <div style={{ display: 'flex', gap: 10 }}>
        <Button onClick={handleSave} disabled={saving}>{saving ? 'Saving…' : 'Save edition'}</Button>
        <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
      </div>
    </div>
  );
}

function useAnimalNames() {
  const [animalNames, setAnimalNames] = useState({});
  useEffect(() => {
    if (!GENERATION_SERVICE_URL) return;
    fetch(`${GENERATION_SERVICE_URL}/animal-names`)
      .then((res) => (res.ok ? res.json() : {}))
      .then(setAnimalNames)
      .catch(() => setAnimalNames({}));
  }, []);
  return animalNames;
}

function LoginScreen() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);

  async function handleLogin(e) {
    e.preventDefault();
    setSending(true);
    setError(null);
    const { error } = await supabase.auth.signInWithOtp({ email });
    setSending(false);
    if (error) {
      console.error('signInWithOtp error:', error);
      setError(error.message);
    } else {
      setSent(true);
    }
  }

  return (
    <div style={pageWrap}>
      <div style={{ maxWidth: 380, margin: '100px auto 0', ...card, textAlign: 'center' }}>
        <h2 style={{ ...heading, fontSize: 24, marginBottom: 20 }}>Amiya Admin</h2>
        {sent ? (
          <p style={{ color: THEME.textMid }}>Check your email for a login link.</p>
        ) : (
          <form onSubmit={handleLogin}>
            <input
              type="email"
              placeholder="your@email.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={inputStyle}
            />
            <Button type="submit" disabled={sending} style={{ ...buttonStyle('primary', sending), width: '100%' }}>
              {sending ? 'Sending…' : 'Send login link'}
            </Button>
            {error && <p style={{ color: THEME.danger, fontSize: 13, marginTop: 10 }}>{error}</p>}
          </form>
        )}
      </div>
    </div>
  );
}

const CYRILLIC_MAP = {
  'А':'a','Б':'b','В':'v','Г':'g','Д':'d','Е':'ye','Ё':'yo','Ж':'j','З':'z',
  'И':'i','Й':'iy','К':'k','Л':'l','М':'m','Н':'n','О':'o','Ө':'q','П':'p',
  'Р':'r','С':'s','Т':'t','У':'u','Ү':'w','Ф':'f','Х':'kh','Ц':'ts','Ч':'ch',
  'Ш':'sh','Щ':'sch','Ь':',','Э':'e','Ю':'yu','Я':'ya'
};

function parseNameTokens(raw) {
  const tokens = [];
  const keyOccCount = {};
  let afterHyphenOrStart = true;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '-') { tokens.push({ type: 'hyphen' }); afterHyphenOrStart = true; continue; }
    const upper = ch.toUpperCase();
    if (!CYRILLIC_MAP[upper]) continue;
    const key = CYRILLIC_MAP[upper];
    const letterCase = afterHyphenOrStart ? 'u' : 'l';
    afterHyphenOrStart = false;
    const kc = key + '-' + letterCase;
    keyOccCount[kc] = (keyOccCount[kc] || 0) + 1;
    tokens.push({ type: 'letter', char: upper, key, case: letterCase, occIndex: keyOccCount[kc] });
  }
  return tokens;
}

function buildLetterVariants(tokens, variantValues) {
  let letterIdx = 0;
  return tokens
    .filter((t) => t.type === 'letter' || t.type === 'hyphen')
    .map((t) => {
      if (t.type === 'hyphen') {
        return { key: '-', case: null, variant: null };
      }
      const v = { key: t.key, case: t.case, variant: String(variantValues[letterIdx] || 1) };
      letterIdx += 1;
      return v;
    });
}

// Variant numbers that have art for a letter, read from the animal-names
// list (built from caption_text.xlsx), so new variants show up by
// themselves once their art is uploaded. Falls back to 1-5 until the list loads.
function variantOptions(key, animalNames, selected) {
  const found = Object.keys(animalNames)
    .filter((k) => k.slice(0, k.lastIndexOf('-')) === key)
    .map((k) => Number(k.slice(k.lastIndexOf('-') + 1)))
    .filter((n) => n > 0);
  const opts = new Set(found.length ? found : [1, 2, 3, 4, 5]);
  if (selected) opts.add(Number(selected));
  return [...opts].sort((a, b) => a - b);
}

// The automatic animal picks for a name (same rule as the website preview,
// e.g. a boy's я starts with variant 2). Returns one variant number per
// letter, or null if the service can't answer or a letter has no art.
async function fetchAutopick(name, gender) {
  if (!GENERATION_SERVICE_URL || !name.trim()) return null;
  try {
    const res = await fetch(`${GENERATION_SERVICE_URL}/autopick`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ child_name: name, gender }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data.unsupported && data.unsupported.length) return null;
    const picks = (data.letter_variants || []).filter((v) => v.key !== '-').map((v) => Number(v.variant) || 1);
    const nLetters = parseNameTokens(name).filter((t) => t.type === 'letter').length;
    return picks.length === nLetters ? picks : null;
  } catch {
    return null;
  }
}

function LetterVariantPicker({ tokens, variants, onChange, animalNames }) {
  const letters = tokens.filter((t) => t.type === 'letter');
  if (!letters.length) return null;

  return (
    <div style={{ marginBottom: 16 }}>
      <label style={labelStyle}>Letter variants</label>
      <div style={{ borderRadius: 14, overflow: 'hidden', border: `1.5px solid ${THEME.border}` }}>
        <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse', background: '#fff' }}>
          <thead>
            <tr style={{ textAlign: 'left', background: THEME.cream2 }}>
              <th style={{ padding: '8px 10px', color: THEME.textMid, fontWeight: 700 }}>Letter</th>
              <th style={{ padding: '8px 10px', color: THEME.textMid, fontWeight: 700 }}>Key</th>
              <th style={{ padding: '8px 10px', color: THEME.textMid, fontWeight: 700 }}>Case</th>
              <th style={{ padding: '8px 10px', color: THEME.textMid, fontWeight: 700 }}>Occurrence</th>
              <th style={{ padding: '8px 10px', color: THEME.textMid, fontWeight: 700 }}>Variant</th>
            </tr>
          </thead>
          <tbody>
            {letters.map((t, i) => {
              const occLabel = ['', '1st', '2nd', '3rd'][t.occIndex] || `${t.occIndex}th`;
              const selected = variants[i];
              const animalName = animalNames[`${t.key}-${selected}`];
              return (
                <tr key={i} style={{ borderTop: `1px solid ${THEME.border}` }}>
                  <td style={{ padding: '6px 10px', fontSize: 16, fontWeight: 700, color: THEME.terra }}>{t.char}</td>
                  <td style={{ fontFamily: 'monospace', color: THEME.textSoft }}>{t.key}-{t.case}</td>
                  <td>{t.case === 'u' ? 'Upper' : 'Lower'}</td>
                  <td style={{ color: THEME.textSoft }}>{occLabel}</td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      {variantOptions(t.key, animalNames, variants[i]).map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => onChange(i, v)}
                          style={{
                            width: 26, height: 26, borderRadius: '50%',
                            border: `1.5px solid ${variants[i] === v ? THEME.terra : THEME.border}`,
                            background: variants[i] === v ? THEME.terra : '#fff',
                            color: variants[i] === v ? '#fff' : THEME.textMid,
                            fontWeight: 700, fontSize: 12, cursor: 'pointer',
                          }}
                        >
                          {v}
                        </button>
                      ))}
                      <span style={{ marginLeft: 8, color: animalName ? THEME.textMid : THEME.danger, fontStyle: animalName ? 'normal' : 'italic', fontSize: 12 }}>
                        {animalName || 'no art for this variant?'}
                      </span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function NewOrderForm({ onCreated, onCancel }) {
  const animalNames = useAnimalNames();
  const [form, setForm] = useState({
    order_number: '',
    child_name: '',
    gender: 'girl',
    tier: 'essential',
    edition: 'classic',
    cover_color: '',
    dedication_text: '',
    photo_url: '',
    recipient_name: '',
    phone: '',
    province: '',
    city: '',
    street_address: '',
    selling_price: '',
    cost: '',
  });
  const [tokens, setTokens] = useState([]);
  const [variantValues, setVariantValues] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  // Pre-fill the variants with the automatic picks (debounced), so they
  // match the website. Any variant can still be changed by hand afterwards.
  useEffect(() => {
    const name = form.child_name;
    const gender = form.gender;
    let stale = false;
    const t = setTimeout(async () => {
      const picks = await fetchAutopick(name, gender);
      if (picks && !stale) setVariantValues(picks);
    }, 500);
    return () => { stale = true; clearTimeout(t); };
  }, [form.child_name, form.gender]);

  function update(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
    if (field === 'child_name') {
      const newTokens = parseNameTokens(value);
      const newLetters = newTokens.filter((t) => t.type === 'letter');
      // Reset variants to default (1) on any name edit -- simpler and more
      // reliable than trying to preserve selections across edits, which
      // was prone to mismatches for repeated letters.
      setTokens(newTokens);
      setVariantValues(newLetters.map(() => 1));
    }
  }

  function setVariant(idx, val) {
    setVariantValues((v) => {
      const copy = [...v];
      copy[idx] = val;
      return copy;
    });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    const letter_variants = buildLetterVariants(tokens, variantValues);

    const { error } = await supabase.from('orders').insert([{
      ...form,
      selling_price: form.selling_price === '' ? null : Number(form.selling_price),
      cost: form.cost === '' ? null : Number(form.cost),
      cover_color: form.edition === 'new_year' && form.cover_color ? form.cover_color : null,
      letter_variants,
      status: 'new',
    }]);
    setSaving(false);
    if (error) {
      setError(error.message);
    } else {
      onCreated();
    }
  }

  const sectionHeading = { ...heading, fontSize: 16, marginTop: 28, marginBottom: 12 };

  return (
    <form onSubmit={handleSubmit} style={{ maxWidth: 560, margin: '0 auto', ...card }}>
      <h2 style={{ ...heading, fontSize: 24, marginBottom: 24 }}>New Order</h2>

      <label style={labelStyle}>Order number</label>
      <input style={inputStyle} required value={form.order_number}
             onChange={(e) => update('order_number', e.target.value)}
             placeholder="e.g. ORD-0001" />

      <label style={labelStyle}>Child's name</label>
      <input style={inputStyle} required value={form.child_name}
             onChange={(e) => update('child_name', e.target.value)} />

      <LetterVariantPicker tokens={tokens} variants={variantValues} onChange={setVariant} animalNames={animalNames} />

      <label style={labelStyle}>Gender</label>
      <select style={inputStyle} value={form.gender} onChange={(e) => update('gender', e.target.value)}>
        <option value="girl">Girl</option>
        <option value="boy">Boy</option>
      </select>

      <label style={labelStyle}>Tier</label>
      <select style={inputStyle} value={form.tier} onChange={(e) => update('tier', e.target.value)}>
        <option value="essential">Essential</option>
        <option value="signature">Signature</option>
        <option value="premium">Premium</option>
      </select>

      <label style={labelStyle}>Edition</label>
      <select style={inputStyle} value={form.edition} onChange={(e) => update('edition', e.target.value)}>
        <option value="classic">Classic</option>
        <option value="new_year">New Year</option>
      </select>
      {form.edition === 'new_year' && (
        <>
          <label style={labelStyle}>Cover color</label>
          <select style={inputStyle} required value={form.cover_color} onChange={(e) => update('cover_color', e.target.value)}>
            <option value="">Choose…</option>
            {Object.keys(COVER_COLORS).map((c) => <option key={c} value={c}>{COVER_COLOR_LABELS[c]}</option>)}
          </select>
        </>
      )}

      <label style={labelStyle}>Dedication text</label>
      <textarea style={{ ...inputStyle, height: 100, fontFamily: "'Nunito', sans-serif" }} value={form.dedication_text}
                onChange={(e) => update('dedication_text', e.target.value)} />

      <label style={labelStyle}>Photo URL (e.g. an ImgBB link)</label>
      <input style={inputStyle} value={form.photo_url}
             onChange={(e) => update('photo_url', e.target.value)} />

      <h3 style={sectionHeading}>Shipping</h3>
      <label style={labelStyle}>Recipient name</label>
      <input style={inputStyle} value={form.recipient_name}
             onChange={(e) => update('recipient_name', e.target.value)} />

      <label style={labelStyle}>Phone</label>
      <input style={inputStyle} value={form.phone}
             onChange={(e) => update('phone', e.target.value)} />

      <label style={labelStyle}>Province</label>
      <input style={inputStyle} value={form.province}
             onChange={(e) => update('province', e.target.value)} />

      <label style={labelStyle}>City</label>
      <input style={inputStyle} value={form.city}
             onChange={(e) => update('city', e.target.value)} />

      <label style={labelStyle}>Street address</label>
      <input style={inputStyle} value={form.street_address}
             onChange={(e) => update('street_address', e.target.value)} />

      <h3 style={sectionHeading}>Financials (optional, can fill in later)</h3>
      <label style={labelStyle}>Selling price</label>
      <input style={inputStyle} type="number" value={form.selling_price}
             onChange={(e) => update('selling_price', e.target.value)} />

      <label style={labelStyle}>Cost</label>
      <input style={inputStyle} type="number" value={form.cost}
             onChange={(e) => update('cost', e.target.value)} />

      {error && <p style={{ color: THEME.danger, fontSize: 13 }}>{error}</p>}

      <div style={{ marginTop: 20, display: 'flex', gap: 10 }}>
        <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Create Order'}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

function OrderList({ onSelect, onNewOrder }) {
  const [orders, setOrders] = useState([]);
  const [filter, setFilter] = useState('all');
  const [editionFilter, setEditionFilter] = useState('all');

  useEffect(() => {
    loadOrders();
  }, [filter, editionFilter]);

  async function loadOrders() {
    let query = supabase.from('orders').select('*').order('created_at', { ascending: false });
    // pending_payment = customer reached checkout but hasn't (yet, or
    // ever) completed payment -- excluded from the default "all" view so
    // abandoned carts don't clutter the real order list. Still fully
    // visible by explicitly selecting that filter.
    if (filter === 'all') query = query.neq('status', 'pending_payment');
    else query = query.eq('status', filter);
    if (editionFilter === 'classic') query = query.neq('edition', 'new_year');
    else if (editionFilter === 'new_year') query = query.eq('edition', 'new_year');
    else if (editionFilter !== 'all') query = query.eq('edition', 'new_year').eq('cover_color', editionFilter);
    const { data } = await query;
    setOrders(data || []);
  }

  const [savingStatusId, setSavingStatusId] = useState(null);
  const [statusError, setStatusError] = useState(null);

  async function handleListStatusChange(order, newStatus) {
    setSavingStatusId(order.id);
    setStatusError(null);
    const { error } = await supabase.from('orders').update({ status: newStatus }).eq('id', order.id);
    setSavingStatusId(null);
    if (error) { setStatusError(`${order.order_number}: status not saved (${error.message})`); return; }
    // Update the row in place; it stays in view until the next reload even
    // if it no longer matches the status filter, so it doesn't vanish mid-click.
    setOrders((list) => list.map((o) => (o.id === order.id ? { ...o, status: newStatus } : o)));
  }

  async function handleDelete(e, order) {
    e.stopPropagation(); // don't trigger the row's onSelect
    const confirmed = window.confirm(
      `Delete order ${order.order_number} (${order.child_name})? This can't be undone.`
    );
    if (!confirmed) return;
    await supabase.from('orders').delete().eq('id', order.id);
    loadOrders();
  }

  function exportToExcel() {
    // Flatten each order into a single row. letter_variants is a JSONB
    // array in the DB, so it's turned into a short readable string here
    // (e.g. "kh-u-1, a-l-1, n-l-1") rather than dumping raw JSON into a cell.
    const rows = orders.map((o) => {
      const lettersStr = (o.letter_variants || [])
        .map((v) => (v.key === '-' ? '-' : `${v.key}-${v.case}-${v.variant}`))
        .join(', ');
      const hasFinancials = o.selling_price != null && o.cost != null;
      return {
        'Order #': o.order_number,
        'Child name': o.child_name,
        'Gender': o.gender,
        'Tier': o.tier,
        'Edition': isNewYear(o) ? 'New Year' : 'Classic',
        'Cover color': isNewYear(o) ? (COVER_COLOR_LABELS[o.cover_color] || 'MISSING') : '',
        'Status': statusLabel(o.status),
        'Letter variants': lettersStr,
        'Dedication text': o.dedication_text,
        'Recipient name': o.recipient_name,
        'Phone': o.phone,
        'Email': o.email,
        'Province': o.province,
        'City': o.city,
        'Street address': o.street_address,
        'Selling price': o.selling_price ?? '',
        'Cost': o.cost ?? '',
        'Profit': hasFinancials ? o.selling_price - o.cost : '',
        'Print PDF URL': o.print_pdf_url || '',
        'Digital pages URL': o.digital_pages_url || '',
        'Created': new Date(o.created_at).toLocaleString(),
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Orders');

    const dateStr = new Date().toISOString().slice(0, 10);
    const filterSuffix = (filter === 'all' ? 'all' : filter) + (editionFilter === 'all' ? '' : `-${editionFilter}`);
    XLSX.writeFile(workbook, `amiya-orders-${filterSuffix}-${dateStr}.xlsx`);
  }

  const allStatusOptions = ['pending_payment', ...STATUS_VALUES, 'generating'];

  return (
    <div>
      <div style={{ marginBottom: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
        <select value={filter} onChange={(e) => setFilter(e.target.value)}
                style={{ ...inputStyle, width: 'auto', marginBottom: 0, padding: '9px 14px' }}>
          <option value="all">All statuses</option>
          {allStatusOptions.map((s) => (
            <option key={s} value={s}>{statusLabel(s)}</option>
          ))}
        </select>
        <select value={editionFilter} onChange={(e) => setEditionFilter(e.target.value)}
                style={{ ...inputStyle, width: 'auto', marginBottom: 0, marginLeft: 10, padding: '9px 14px' }}>
          <option value="all">All editions</option>
          <option value="classic">Classic</option>
          <option value="new_year">🎄 New Year (all colors)</option>
          {Object.keys(COVER_COLORS).map((c) => <option key={c} value={c}>🎄 New Year · {COVER_COLOR_LABELS[c]}</option>)}
        </select>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <Button variant="secondary" onClick={exportToExcel} disabled={!orders.length}>
            Export to Excel
          </Button>
          <Button onClick={onNewOrder}>+ New Order</Button>
        </div>
      </div>
      {statusError && <p style={{ color: THEME.danger, fontSize: 13, margin: '0 0 12px' }}>{statusError}</p>}
      <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
        <table width="100%" cellPadding={0} style={{ borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ textAlign: 'left', background: THEME.cream2 }}>
              <th style={{ padding: '12px 16px', color: THEME.textMid, fontSize: 12, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase' }}>Order #</th>
              <th style={{ padding: '12px 16px', color: THEME.textMid, fontSize: 12, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase' }}>Child</th>
              <th style={{ padding: '12px 16px', color: THEME.textMid, fontSize: 12, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase' }}>Tier</th>
              <th style={{ padding: '12px 16px', color: THEME.textMid, fontSize: 12, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase' }}>Status</th>
              <th style={{ padding: '12px 16px', color: THEME.textMid, fontSize: 12, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase' }}>Created</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id} onClick={() => onSelect(o)}
                  style={{ borderTop: `1px solid ${THEME.border}`, cursor: 'pointer' }}
                  onMouseEnter={(e) => e.currentTarget.style.background = THEME.cream}
                  onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}>
                <td style={{ padding: '14px 16px', fontWeight: 600 }}>{o.order_number}</td>
                <td style={{ padding: '14px 16px' }}>
                  {o.child_name} ({o.gender})
                  {isNewYear(o) && <div style={{ marginTop: 4 }}><EditionTag order={o} /></div>}
                </td>
                <td style={{ padding: '14px 16px', color: THEME.textMid }}>{o.tier}</td>
                <td style={{ padding: '14px 16px' }}>
                  {o.status === 'pending_payment' || o.status === 'generating'
                    ? <StatusPill status={o.status} />
                    : <StatusSelect status={o.status} disabled={savingStatusId === o.id}
                                    onChange={(s) => handleListStatusChange(o, s)} />}
                </td>
                <td style={{ padding: '14px 16px', color: THEME.textSoft, fontSize: 13 }}>{new Date(o.created_at).toLocaleDateString()}</td>
                <td style={{ padding: '14px 16px' }}>
                  <Button variant="danger" onClick={(e) => handleDelete(e, o)}>
                    Delete
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function LetterVariantsSection({ order, animalNames, onChanged }) {
  const tokens = parseNameTokens(order.child_name);
  const letters = tokens.filter((t) => t.type === 'letter');
  const initialEntries = (order.letter_variants || []).filter((v) => v.key !== '-');
  const initialComplete = letters.length > 0 && initialEntries.length === letters.length
    && initialEntries.every((v) => v.variant != null);

  // Track the latest saved variants locally, rather than only reading
  // order.letter_variants -- this way the read-only view reflects a save
  // immediately, without depending on the parent's order prop refreshing.
  const [savedEntries, setSavedEntries] = useState(initialEntries);
  const [editing, setEditing] = useState(!initialComplete);
  const [variantValues, setVariantValues] = useState(() =>
    letters.map((t, i) => Number(initialEntries[i]?.variant) || 1)
  );
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [saveError, setSaveError] = useState(null);

  // No variants saved yet (new name, or an order added without them):
  // start from the automatic picks instead of all 1s.
  useEffect(() => {
    if (initialComplete) return;
    let cancelled = false;
    fetchAutopick(order.child_name, order.gender).then((picks) => {
      if (picks && !cancelled) setVariantValues(picks);
    });
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!letters.length) return null;

  function setVariant(idx, val) {
    setVariantValues((v) => {
      const copy = [...v];
      copy[idx] = val;
      return copy;
    });
  }

  async function handleSave() {
    setSaving(true);
    const letter_variants = buildLetterVariants(tokens, variantValues);
    const { error: err } = await supabase.from('orders').update({ letter_variants }).eq('id', order.id);
    setSaving(false);
    if (err) { setSaveError(err.message); return; }
    setSaveError(null);
    setEditing(false);
    onChanged({ letter_variants });
    setSavedEntries(letter_variants.filter((v) => v.key !== '-'));
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 2500);
  }

  const hasAllVariantsSet = savedEntries.length === letters.length && savedEntries.every((v) => v.variant != null);

  if (editing) {
    return (
      <div style={{ marginTop: 20 }}>
        <p style={{ ...heading, fontSize: 14, marginBottom: 8 }}>Letter variants</p>
        <LetterVariantPicker tokens={tokens} variants={variantValues} onChange={setVariant} animalNames={animalNames} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Button onClick={handleSave} disabled={saving}>{saving ? 'Saving…' : 'Save letter variants'}</Button>
          {hasAllVariantsSet && (
            <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          )}
        </div>
        {saveError && <p style={{ color: THEME.danger, fontSize: 13, marginTop: 8 }}>Not saved: {saveError}</p>}
      </div>
    );
  }

  return (
    <div style={{ marginTop: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
        <p style={{ ...heading, fontSize: 14, margin: 0 }}>Letter variants chosen</p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {justSaved && <span style={{ color: '#4A8F5C', fontSize: 13, fontWeight: 600 }}>✓ Saved</span>}
          <Button variant="secondary" onClick={() => setEditing(true)}>Edit variants</Button>
        </div>
      </div>
      <div style={{ borderRadius: 12, overflow: 'hidden', border: `1.5px solid ${THEME.border}` }}>
        <table style={{ fontSize: 13, borderCollapse: 'collapse', width: '100%', background: '#fff' }}>
          <thead>
            <tr style={{ textAlign: 'left', background: THEME.cream2 }}>
              <th style={{ padding: '6px 10px', color: THEME.textMid, fontWeight: 700 }}>Letter</th>
              <th style={{ padding: '6px 10px', color: THEME.textMid, fontWeight: 700 }}>Key</th>
              <th style={{ padding: '6px 10px', color: THEME.textMid, fontWeight: 700 }}>Case</th>
              <th style={{ padding: '6px 10px', color: THEME.textMid, fontWeight: 700 }}>Occurrence</th>
              <th style={{ padding: '6px 10px', color: THEME.textMid, fontWeight: 700 }}>Variant</th>
              <th style={{ padding: '6px 10px', color: THEME.textMid, fontWeight: 700 }}>Animal</th>
            </tr>
          </thead>
          <tbody>
            {letters.map((t, i) => {
              const v = savedEntries[i];
              const occLabel = ['', '1st', '2nd', '3rd'][t.occIndex] || `${t.occIndex}th`;
              const animalName = v ? animalNames[`${v.key}-${v.variant}`] : null;
              return (
                <tr key={i} style={{ borderTop: `1px solid ${THEME.border}` }}>
                  <td style={{ padding: '6px 10px', fontWeight: 700, color: THEME.terra }}>{t.char}</td>
                  <td style={{ padding: '6px 10px', fontFamily: 'monospace', color: THEME.textSoft }}>{t.key}-{t.case}</td>
                  <td style={{ padding: '6px 10px' }}>{t.case === 'u' ? 'Upper' : 'Lower'}</td>
                  <td style={{ padding: '6px 10px', color: THEME.textSoft }}>{occLabel}</td>
                  <td style={{ padding: '6px 10px' }}>{v ? v.variant : '—'}</td>
                  <td style={{ padding: '6px 10px' }}>{animalName || '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Editing the child's name. Letter variants are picked per letter of the
// name, so a new name clears them -- they must be picked again (and the
// book regenerated, if it was already generated with the old name).
function ChildNameSection({ order, onChanged }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(order.child_name || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const hadVariants = (order.letter_variants || []).length > 0;
  const changed = name.trim() !== order.child_name;

  async function handleSave() {
    const newName = name.trim();
    if (!newName) { setError('Name can\'t be empty'); return; }
    if (!parseNameTokens(newName).some((t) => t.type === 'letter')) {
      setError('Use Cyrillic letters only'); return;
    }
    setSaving(true);
    setError(null);
    const patch = { child_name: newName, letter_variants: [] };
    const { error: err } = await supabase.from('orders').update(patch).eq('id', order.id);
    setSaving(false);
    if (err) { setError(err.message); return; }
    setEditing(false);
    onChanged(patch);
  }

  if (!editing) {
    return (
      <p style={{ margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 10 }}>
        <strong style={{ color: THEME.textMid }}>Child name:</strong> {order.child_name}
        <Button variant="ghost" onClick={() => { setName(order.child_name || ''); setEditing(true); }}>Edit</Button>
      </p>
    );
  }

  return (
    <div style={{ margin: '0 0 12px', padding: 14, borderRadius: 14, background: THEME.cream2, maxWidth: 400 }}>
      <label style={labelStyle}>Child name</label>
      <input style={{ ...inputStyle, marginBottom: 8 }} value={name} maxLength={30}
             onChange={(e) => setName(e.target.value)} autoFocus />
      {changed && hadVariants && (
        <p style={{ fontSize: 12, color: THEME.danger, margin: '0 0 8px' }}>
          Saving a new name clears the letter variants — you'll pick them again for the new letters.
          {order.print_pdf_url ? ' Regenerate the book and cover afterwards.' : ''}
        </p>
      )}
      {error && <p style={{ fontSize: 12, color: THEME.danger, margin: '0 0 8px' }}>{error}</p>}
      <div style={{ display: 'flex', gap: 10 }}>
        <Button onClick={handleSave} disabled={saving || !changed}>{saving ? 'Saving…' : 'Save name'}</Button>
        <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
      </div>
    </div>
  );
}

function DedicationSection({ order, onChanged }) {
  const savedText = order.dedication_text || '';
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(savedText);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [saveError, setSaveError] = useState(null);

  async function handleSave() {
    setSaving(true);
    const { error: err } = await supabase.from('orders').update({ dedication_text: text }).eq('id', order.id);
    setSaving(false);
    if (err) { setSaveError(err.message); return; }
    setSaveError(null);
    setEditing(false);
    onChanged({ dedication_text: text });
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 2500);
  }

  function handleCancel() {
    setText(savedText);
    setEditing(false);
  }

  if (editing) {
    return (
      <div style={{ marginTop: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <strong style={{ color: THEME.textMid }}>Dedication:</strong>
          <span style={{ fontSize: 12, color: THEME.textSoft }}>{text.length} / 1200</span>
        </div>
        <textarea
          value={text}
          maxLength={1200}
          onChange={(e) => setText(e.target.value)}
          style={{ ...inputStyle, minHeight: 110, maxWidth: 400, marginBottom: 8 }}
        />
        <div style={{ display: 'flex', gap: 10 }}>
          <Button onClick={handleSave} disabled={saving}>{saving ? 'Saving…' : 'Save dedication'}</Button>
          <Button variant="ghost" onClick={handleCancel}>Cancel</Button>
        </div>
        {saveError && <p style={{ color: THEME.danger, fontSize: 13, marginTop: 8 }}>Not saved: {saveError}</p>}
      </div>
    );
  }

  return (
    <div style={{ marginTop: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
        <strong style={{ color: THEME.textMid }}>Dedication:</strong>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {justSaved && <span style={{ color: '#4A8F5C', fontSize: 13, fontWeight: 600 }}>✓ Saved</span>}
          <Button variant="secondary" onClick={() => { setText(savedText); setEditing(true); }}>Edit</Button>
        </div>
      </div>
      <p style={{ whiteSpace: 'pre-wrap', maxWidth: 400, color: THEME.text, background: THEME.cream, padding: 12, borderRadius: 10, fontSize: 14 }}>{savedText}</p>
    </div>
  );
}

// Mirrors the standalone URL Generator tool's exact encoding logic
// (variants grouped by key+case in occurrence order, dot-notation for
// repeats, whole group skipped if every occurrence is the default variant
// 1) -- built from data already on the order, so nothing needs re-typing.
function buildVariantsUrlParam(tokens, letterVariantEntries) {
  const letters = tokens.filter((t) => t.type === 'letter');
  const groups = {};
  letters.forEach((t, i) => {
    const kc = `${t.key}-${t.case}`;
    if (!groups[kc]) groups[kc] = [];
    groups[kc].push(Number(letterVariantEntries[i]?.variant) || 1);
  });
  const parts = [];
  for (const [kc, vals] of Object.entries(groups)) {
    if (vals.length === 1) {
      if (vals[0] === 1) continue;
      parts.push(`${kc}:${vals[0]}`);
    } else {
      if (vals.every((x) => x === 1)) continue;
      parts.push(`${kc}:${vals.join('.')}`);
    }
  }
  return parts.join(',');
}

function getNameUrlVal(tokens) {
  return tokens.map((t) => (t.type === 'hyphen' ? '-' : t.case === 'u' ? t.char : t.char.toLowerCase())).join('');
}

// Same resize approach as the checkout site's onPhoto handler -- caps
// the longest side at 2000px and re-encodes as JPEG q0.85, comfortably
// covering the 140mm print photo box at true 300dpi (needs ~1654px)
// while keeping the upload small and reliable.
function resizeImageFile(file, maxDim, quality) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) { height = Math.round(height * (maxDim / width)); width = maxDim; }
          else { width = Math.round(width * (maxDim / height)); height = maxDim; }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => resolve(e.target.result); // fall back to the original rather than fail
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function PhotoSection({ order, onChanged }) {
  const photoUrl = order.photo_url;
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState(null);
  const [justUploaded, setJustUploaded] = useState(false);

  async function handleFileChange(e) {
    const file = e.target.files[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const dataUrl = await resizeImageFile(file, 2000, 0.85);
      const base64 = dataUrl.split(',')[1];
      const contentType = dataUrl.split(';')[0].split(':')[1];

      const res = await fetch(`${GENERATION_SERVICE_URL}/upload-photo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_number: order.order_number,
          image_base64: base64,
          content_type: contentType,
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        throw new Error(errBody?.detail || `upload failed (${res.status})`);
      }
      const result = await res.json();

      const { error: err } = await supabase.from('orders').update({ photo_url: result.photo_url }).eq('id', order.id);
      if (err) throw new Error(err.message);
      onChanged({ photo_url: result.photo_url });
      setJustUploaded(true);
      setTimeout(() => setJustUploaded(false), 2500);
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
      e.target.value = ''; // allow re-selecting the same file again if needed
    }
  }

  return (
    <div>
      {photoUrl && (
        <img src={photoUrl} alt="Child" width={200}
             style={{ borderRadius: 16, boxShadow: `0 4px 20px ${THEME.shadow}`, display: 'block', marginBottom: 10 }} />
      )}
      <label style={{ ...buttonStyle('secondary', uploading), display: 'inline-block', cursor: uploading ? 'default' : 'pointer' }}>
        {uploading ? 'Uploading…' : photoUrl ? 'Replace photo' : 'Upload photo'}
        <input type="file" accept="image/*" onChange={handleFileChange} disabled={uploading} style={{ display: 'none' }} />
      </label>
      {justUploaded && <p style={{ color: '#4A8F5C', fontSize: 13, fontWeight: 600, marginTop: 6 }}>✓ Saved</p>}
      {error && <p style={{ color: THEME.danger, fontSize: 13, marginTop: 6 }}>{error}</p>}
    </div>
  );
}

function DigitalBookUrlSection({ order }) {
  const [from, setFrom] = useState('');
  const [book, setBook] = useState(order.heyzine_book_id || '');
  const [copied, setCopied] = useState(false);
  useEffect(() => { setBook(order.heyzine_book_id || ''); }, [order.heyzine_book_id]);

  const tokens = parseNameTokens(order.child_name);
  const letters = tokens.filter((t) => t.type === 'letter');
  const letterVariantEntries = (order.letter_variants || []).filter((v) => v.key !== '-');
  const variantsComplete = letters.length > 0 && letterVariantEntries.length === letters.length
    && letterVariantEntries.every((v) => v.variant != null);

  if (!letters.length) return null;

  if (!variantsComplete) {
    return (
      <div style={{ marginTop: 20 }}>
        <p style={{ ...heading, fontSize: 14, marginBottom: 4 }}>Digital book preview link</p>
        <p style={{ fontSize: 13, color: THEME.textSoft, fontStyle: 'italic' }}>
          Set letter variants above first -- the preview link needs to know which art each letter uses.
        </p>
      </div>
    );
  }

  const animal = order.gender === 'boy' ? 'Арслан' : 'Цагаан баавгай';
  const variants = buildVariantsUrlParam(tokens, letterVariantEntries);
  const p = new URLSearchParams();
  p.set('name', getNameUrlVal(tokens));
  p.set('gender', order.gender);
  p.set('animal', animal);
  if (from.trim()) p.set('from', from.trim());
  if (book.trim()) p.set('book', book.trim());
  p.set('hearts', '1');
  if (variants) p.set('variants', variants);
  if (isNewYear(order)) {
    p.set('edition', 'newyear');
    if (order.cover_color) p.set('cover', order.cover_color);
  }
  const url = 'https://book.amiyapublishing.com/?' + p.toString();

  function handleCopy() {
    navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div style={{ marginTop: 20, padding: 18, borderRadius: 16, background: THEME.cream2, maxWidth: 420 }}>
      <p style={{ ...heading, fontSize: 14, marginBottom: 12 }}>Digital book preview link</p>

      <label style={labelStyle}>From (optional)</label>
      <input style={{ ...inputStyle, marginBottom: 10 }} value={from} onChange={(e) => setFrom(e.target.value)} />

      <label style={labelStyle}>Heyzine Book ID (auto-filled after Generate Book; edit if needed)</label>
      <input style={{ ...inputStyle, marginBottom: 10 }} value={book} onChange={(e) => setBook(e.target.value)} />

      <p style={{ fontSize: 12, color: THEME.textSoft, wordBreak: 'break-all', background: '#fff',
                  padding: 10, borderRadius: 8, marginBottom: 10, border: `1px solid ${THEME.border}` }}>
        {url}
      </p>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <Button variant="secondary" onClick={handleCopy}>{copied ? '✓ Copied' : 'Copy link'}</Button>
        <a href={url} target="_blank" rel="noreferrer" style={{ color: THEME.terra, fontWeight: 600, fontSize: 13, textDecoration: 'none' }}>
          Open preview →
        </a>
      </div>
    </div>
  );
}

function FinancialsPanel({ order, onChanged }) {
  const [sellingPrice, setSellingPrice] = useState(order.selling_price ?? '');
  const [cost, setCost] = useState(order.cost ?? '');
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  const profit = (sellingPrice !== '' && cost !== '')
    ? Number(sellingPrice) - Number(cost)
    : null;

  async function handleSave() {
    setSaving(true);
    setJustSaved(false);
    const patch = {
      selling_price: sellingPrice === '' ? null : Number(sellingPrice),
      cost: cost === '' ? null : Number(cost),
    };
    const { error: err } = await supabase.from('orders').update(patch).eq('id', order.id);
    setSaving(false);
    if (err) { window.alert(`Not saved: ${err.message}`); return; }
    onChanged(patch);
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 2500);
  }

  return (
    <div style={{ marginTop: 20, padding: 18, borderRadius: 16, background: THEME.cream2, maxWidth: 320 }}>
      <p style={{ ...heading, fontSize: 14, marginBottom: 12 }}>Financials</p>
      <label style={labelStyle}>Selling price</label>
      <input type="number" style={{ ...inputStyle, marginBottom: 10 }}
             value={sellingPrice} onChange={(e) => setSellingPrice(e.target.value)} />
      <label style={labelStyle}>Cost</label>
      <input type="number" style={{ ...inputStyle, marginBottom: 10 }}
             value={cost} onChange={(e) => setCost(e.target.value)} />
      <p style={{ fontSize: 14, marginBottom: 14 }}>
        <strong style={{ color: THEME.text }}>Profit:</strong>{' '}
        <span style={{ color: THEME.terra, fontWeight: 700 }}>{profit === null ? '—' : profit.toLocaleString()}</span>
      </p>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <Button onClick={handleSave} disabled={saving}>{saving ? 'Saving…' : 'Save financials'}</Button>
        {justSaved && <span style={{ color: '#4A8F5C', fontSize: 13, fontWeight: 600 }}>✓ Saved</span>}
      </div>
    </div>
  );
}

function OrderDetail({ order, onBack, onChanged, animalNames }) {
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState(null);
  const [generatingCover, setGeneratingCover] = useState(false);
  const [coverError, setCoverError] = useState(null);

  async function handleGenerate() {
    setGenerating(true);
    setError(null);
    // Always build from what's saved in the database right now, never from
    // a copy held by this page -- so the book can't be made with an old
    // dedication, photo or letter choice.
    const { data: fresh, error: loadErr } = await supabase.from('orders').select('*').eq('id', order.id).single();
    if (loadErr || !fresh) { setGenerating(false); setError(`Couldn't load the order: ${loadErr?.message || 'not found'}`); return; }
    onChanged(fresh);
    order = fresh;
    if (editionProblem(order)) { setGenerating(false); setError(editionProblem(order)); return; }
    try {
      await supabase.from('orders').update({ status: 'generating' }).eq('id', order.id);
      onChanged({ status: 'generating' });

      const res = await fetch(`${GENERATION_SERVICE_URL}/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_number: order.order_number,
          child_name: order.child_name,
          gender: order.gender,
          tier: order.tier,
          dedication_text: order.dedication_text,
          photo_url: order.photo_url,
          letter_variants: order.letter_variants,
          edition: order.edition || 'classic',
          cover_color: isNewYear(order) ? order.cover_color : null,
          page_set: order.page_set || null,
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        throw new Error(`Generation failed (${res.status}): ${errBody?.detail || 'unknown error'}`);
      }
      const result = await res.json();

      const patch = {
        status: 'ready',
        print_pdf_url: result.print_pdf_url,
        digital_pages_url: result.digital_pages_url,
        ...(result.heyzine_book_id ? { heyzine_book_id: result.heyzine_book_id } : {}),
      };
      await supabase.from('orders').update(patch).eq('id', order.id);
      onChanged(patch);
    } catch (err) {
      setError(err.message);
      await supabase.from('orders').update({ status: 'new' }).eq('id', order.id);
      onChanged({ status: 'new' });
    } finally {
      setGenerating(false);
    }
  }

  async function handleStatusChange(newStatus) {
    const { error: err } = await supabase.from('orders').update({ status: newStatus }).eq('id', order.id);
    if (err) { setError(`Status not saved: ${err.message}`); return; }
    onChanged({ status: newStatus });
  }

  async function handleGenerateCover() {
    // Independent of the interior book -- can be generated any time,
    // doesn't touch order status, doesn't require /generate to have run.
    setGeneratingCover(true);
    setCoverError(null);
    const { data: fresh } = await supabase.from('orders').select('*').eq('id', order.id).single();
    if (fresh) { onChanged(fresh); order = fresh; }
    if (editionProblem(order)) { setGeneratingCover(false); setCoverError(editionProblem(order)); return; }
    try {
      const res = await fetch(`${GENERATION_SERVICE_URL}/generate-cover`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_number: order.order_number,
          child_name: order.child_name,
          gender: order.gender,
          edition: order.edition || 'classic',
          cover_color: isNewYear(order) ? order.cover_color : null,
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        throw new Error(`Cover generation failed (${res.status}): ${errBody?.detail || 'unknown error'}`);
      }
      const result = await res.json();

      await supabase.from('orders').update({
        cover_pdf_url: result.cover_pdf_url,
      }).eq('id', order.id);
      onChanged({ cover_pdf_url: result.cover_pdf_url });
    } catch (err) {
      setCoverError(err.message);
    } finally {
      setGeneratingCover(false);
    }
  }

  async function handleDelete() {
    const confirmed = window.confirm(
      `Delete order ${order.order_number} (${order.child_name})? This can't be undone.`
    );
    if (!confirmed) return;
    await supabase.from('orders').delete().eq('id', order.id);
    onBack();
  }

  const selectStyle = { ...inputStyle, width: 'auto', marginBottom: 0, display: 'inline-block', padding: '7px 12px' };

  return (
    <div>
      <Button variant="ghost" onClick={onBack} style={{ ...buttonStyle('ghost'), paddingLeft: 0, marginBottom: 8 }}>&larr; Back to orders</Button>
      <h2 style={{ ...heading, fontSize: 26, marginBottom: 20, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        {order.order_number} — {order.child_name} <EditionTag order={order} />
      </h2>

      <div style={{ ...card, display: 'flex', gap: 40 }}>
        <div style={{ flex: 1 }}>
          <ChildNameSection order={order} onChanged={onChanged} />
          <p style={{ margin: '0 0 8px' }}><strong style={{ color: THEME.textMid }}>Gender:</strong> {order.gender}</p>
          <p style={{ margin: '0 0 8px' }}><strong style={{ color: THEME.textMid }}>Tier:</strong> {order.tier}</p>
          <EditionSection key={`${order.edition}-${order.cover_color}`} order={order} onChanged={onChanged} />
          <PageSetSection order={order} onChanged={onChanged} />
          {order.promo_code && (
            <p style={{ margin: '0 0 8px' }}><strong style={{ color: THEME.textMid }}>Code used:</strong> {order.promo_code}
              {order.discount_amount != null && <span style={{ color: THEME.textSoft }}> (−₮{Number(order.discount_amount).toLocaleString('en-US')})</span>}</p>
          )}
          <p style={{ margin: '0 0 8px' }}><strong style={{ color: THEME.textMid }}>Email:</strong> {order.email || '—'}</p>
          <p style={{ margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 8 }}>
            <strong style={{ color: THEME.textMid }}>Status:</strong>
            <select value={order.status} onChange={(e) => handleStatusChange(e.target.value)} style={selectStyle}>
              {!STATUS_VALUES.includes(order.status) && (
                <option value={order.status}>{statusLabel(order.status)}</option>
              )}
              {STATUS_VALUES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
            </select>
          </p>
          <DedicationSection order={order} onChanged={onChanged} />
          <p style={{ marginTop: 16 }}><strong style={{ color: THEME.textMid }}>Shipping:</strong> {order.recipient_name}, {order.street_address}, {order.city}, {order.province} — {order.phone}</p>

          <LetterVariantsSection order={order} animalNames={animalNames} onChanged={onChanged} />
          <FinancialsPanel order={order} onChanged={onChanged} />
          <DigitalBookUrlSection order={order} />
        </div>
        <div>
          <PhotoSection order={order} onChanged={onChanged} />
        </div>
      </div>

      <div style={{ marginTop: 24, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button onClick={handleGenerate} disabled={generating}>
          {generating ? 'Generating…' : 'Generate Book'}
        </Button>
        <Button onClick={handleGenerateCover} disabled={generatingCover} variant="secondary">
          {generatingCover ? 'Generating…' : 'Generate Cover'}
        </Button>
        <Button variant="danger" onClick={handleDelete}>Delete order</Button>
      </div>
      {error && <p style={{ color: THEME.danger, fontSize: 13, marginTop: 10 }}>{error}</p>}
      {coverError && <p style={{ color: THEME.danger, fontSize: 13, marginTop: 10 }}>{coverError}</p>}

      <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {order.print_pdf_url && (
          <a href={order.print_pdf_url} target="_blank" rel="noreferrer" style={{ color: THEME.terra, fontWeight: 600, textDecoration: 'none' }}>
            Download print PDF →
          </a>
        )}
        {order.digital_pages_url && (
          <a href={order.digital_pages_url} target="_blank" rel="noreferrer" style={{ color: THEME.terra, fontWeight: 600, textDecoration: 'none' }}>
            Digital pages PDF (for Heyzine) →
          </a>
        )}
        {order.cover_pdf_url && (
          <a href={order.cover_pdf_url} target="_blank" rel="noreferrer" style={{ color: THEME.terra, fontWeight: 600, textDecoration: 'none' }}>
            Download cover PDF →
          </a>
        )}
        <p style={{ fontSize: 12, color: THEME.textMid, margin: '4px 0 0' }}>
          Book and cover PDFs are deleted from storage 7 days after they're made. Save them to your computer;
          you can always regenerate them from this order. The digital book keeps working.
        </p>
      </div>
    </div>
  );
}

// =====================================================================
// Codes & gift cards
// Reads/writes the promo_codes table that the checkout site uses.
//   type 'percent'   -> discount codes you create here
//   type 'gift_card' -> bought on the website (or made here by hand)
// =====================================================================
const SITE_URL = 'https://amiyapublishing.com';
const TIER_SHORT = { signature: 'Signature', premium: 'Premium' };
const CODE_STATUS = {
  active:   { label: 'Active',   color: '#4A8F5C' },
  used:     { label: 'Used',     color: THEME.textSoft },
  disabled: { label: 'Disabled', color: THEME.danger },
  pending_payment: { label: 'Not paid', color: THEME.gold },
};
// Same alphabet as the website: no 0/O, 1/I/L, so printed codes can't be mistyped
const GIFT_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newGiftCode() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return 'AMIYA-GIFT-' + Array.from(bytes, (b) => GIFT_ALPHABET[b % GIFT_ALPHABET.length]).join('');
}
const thStyle = { padding: '10px 14px', color: THEME.textMid, fontSize: 12, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', textAlign: 'left' };
const tdStyle = { padding: '12px 14px', fontSize: 13, verticalAlign: 'top' };
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString() : '—');
const fmtMnt = (n) => (n == null ? '—' : '₮' + Number(n).toLocaleString('en-US'));

function CodeStatusPill({ status }) {
  const st = CODE_STATUS[status] || { label: status, color: THEME.textSoft };
  return (
    <span style={{ display: 'inline-block', fontFamily: "'Comfortaa', cursive", fontWeight: 700, fontSize: 11,
                   padding: '4px 12px', borderRadius: 100, background: `${st.color}1A`, color: st.color }}>
      {st.label}
    </span>
  );
}

function NewDiscountCodeForm({ onCreated }) {
  const [code, setCode] = useState('');
  const [percent, setPercent] = useState('');
  const [expires, setExpires] = useState('');
  const [maxUses, setMaxUses] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  async function handleCreate(e) {
    e.preventDefault();
    const c = code.trim().toUpperCase().replace(/\s+/g, '');
    const pct = Number(percent);
    if (!/^[A-Z0-9-]{3,30}$/.test(c)) { setError('Code: 3–30 letters/numbers (Latin), no spaces'); return; }
    if (!(pct >= 1 && pct <= 100)) { setError('Percent must be between 1 and 100'); return; }
    if (maxUses !== '' && !(Number(maxUses) >= 1)) { setError('Max uses must be 1 or more, or empty for unlimited'); return; }
    setSaving(true); setError(null);
    const { error: err } = await supabase.from('promo_codes').insert([{
      code: c,
      type: 'percent',
      percent: pct,
      // the code works until the end of that day, Ulaanbaatar time
      expires_at: expires ? `${expires}T23:59:59+08:00` : null,
      max_uses: maxUses === '' ? null : Number(maxUses),
      note: note.trim() || null,
    }]);
    setSaving(false);
    if (err) { setError(err.code === '23505' ? 'That code already exists' : err.message); return; }
    setCode(''); setPercent(''); setExpires(''); setMaxUses(''); setNote('');
    onCreated();
  }

  return (
    <form onSubmit={handleCreate} style={{ ...card, marginBottom: 20 }}>
      <p style={{ ...heading, fontSize: 16, marginBottom: 14 }}>New discount code</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0 14px' }}>
        <div><label style={labelStyle}>Code</label>
          <input style={{ ...inputStyle, textTransform: 'uppercase' }} value={code} onChange={(e) => setCode(e.target.value)} placeholder="NAMAR15" /></div>
        <div><label style={labelStyle}>Percent off</label>
          <input style={inputStyle} type="number" min="1" max="100" value={percent} onChange={(e) => setPercent(e.target.value)} placeholder="15" /></div>
        <div><label style={labelStyle}>Last day (optional)</label>
          <input style={inputStyle} type="date" value={expires} onChange={(e) => setExpires(e.target.value)} /></div>
        <div><label style={labelStyle}>Max orders (optional)</label>
          <input style={inputStyle} type="number" min="1" value={maxUses} onChange={(e) => setMaxUses(e.target.value)} placeholder="Unlimited" /></div>
      </div>
      <label style={labelStyle}>Note (optional)</label>
      <input style={inputStyle} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Sarnai's Instagram followers" />
      {error && <p style={{ color: THEME.danger, fontSize: 13, margin: '0 0 10px' }}>{error}</p>}
      <Button type="submit" disabled={saving}>{saving ? 'Creating…' : 'Create code'}</Button>
      <p style={{ fontSize: 12, color: THEME.textSoft, margin: '10px 0 0' }}>
        Takes the percent off the book price (not the long-name fee). One code per order; customers can type it in any case.
      </p>
    </form>
  );
}

function NewGiftCardForm({ onCreated }) {
  const [tier, setTier] = useState('premium');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [created, setCreated] = useState(null);

  async function handleCreate(e) {
    e.preventDefault();
    if (!from.trim() || !to.trim()) { setError('Fill in From and To'); return; }
    setSaving(true); setError(null);
    for (let attempt = 0; attempt < 4; attempt++) {
      const code = newGiftCode();
      const { error: err } = await supabase.from('promo_codes').insert([{
        code, type: 'gift_card', tier, status: 'active', max_uses: 1,
        from_name: from.trim(), to_name: to.trim(),
        activated_at: new Date().toISOString(),
        note: note.trim() || 'Made in dashboard',
      }]);
      if (!err) {
        setSaving(false); setCreated(code); setFrom(''); setTo(''); setNote('');
        onCreated();
        return;
      }
      if (err.code !== '23505') { setSaving(false); setError(err.message); return; }
    }
    setSaving(false); setError('Could not create a unique code, try again');
  }

  return (
    <form onSubmit={handleCreate} style={{ ...card, marginBottom: 20 }}>
      <p style={{ ...heading, fontSize: 16, marginBottom: 6 }}>Make a gift card by hand</p>
      <p style={{ fontSize: 12, color: THEME.textSoft, margin: '0 0 14px' }}>
        For giveaways or cards paid outside the website. Cards bought on the website appear below automatically.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0 14px' }}>
        <div><label style={labelStyle}>Package</label>
          <select style={inputStyle} value={tier} onChange={(e) => setTier(e.target.value)}>
            <option value="premium">Premium</option>
            <option value="signature">Signature</option>
          </select></div>
        <div><label style={labelStyle}>From (Хэнээс)</label>
          <input style={inputStyle} value={from} maxLength={40} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><label style={labelStyle}>To (Хэнд)</label>
          <input style={inputStyle} value={to} maxLength={40} onChange={(e) => setTo(e.target.value)} /></div>
      </div>
      <label style={labelStyle}>Note (optional)</label>
      <input style={inputStyle} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Instagram giveaway October" />
      {error && <p style={{ color: THEME.danger, fontSize: 13, margin: '0 0 10px' }}>{error}</p>}
      <Button type="submit" disabled={saving}>{saving ? 'Creating…' : 'Create gift card'}</Button>
      {created && (
        <p style={{ fontSize: 13, margin: '12px 0 0' }}>
          ✓ Created <strong>{created}</strong> —{' '}
          <a href={`${SITE_URL}/?gift=${created}`} target="_blank" rel="noreferrer" style={{ color: THEME.terra, fontWeight: 600 }}>
            open the card to download
          </a>
        </p>
      )}
    </form>
  );
}

function CodesPage() {
  const [view, setView] = useState('gift_card');
  const [rows, setRows] = useState([]);
  const [showUnpaid, setShowUnpaid] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [copied, setCopied] = useState(null);

  useEffect(() => { load(); }, [view]);

  async function load() {
    const { data, error } = await supabase.from('promo_codes').select('*')
      .eq('type', view).order('created_at', { ascending: false });
    setLoadError(error ? error.message : null);
    setRows(data || []);
  }

  async function setStatus(row, status) {
    await supabase.from('promo_codes').update({ status }).eq('id', row.id);
    load();
  }

  function copyLink(code) {
    navigator.clipboard.writeText(`${SITE_URL}/?gift=${code}`).then(() => {
      setCopied(code); setTimeout(() => setCopied(null), 2000);
    });
  }

  const visible = rows.filter((r) => showUnpaid || r.status !== 'pending_payment');
  const sold = rows.filter((r) => r.type === 'gift_card' && r.code && r.price_paid != null);
  const soldTotal = sold.reduce((sum, r) => sum + (r.price_paid || 0), 0);
  const tabBtn = (v, label) => (
    <button type="button" onClick={() => setView(v)}
            style={{ ...buttonStyle(view === v ? 'primary' : 'secondary'), padding: '9px 20px' }}>{label}</button>
  );

  return (
    <div>
      <div style={{ display: 'flex', gap: 10, marginBottom: 20 }}>
        {tabBtn('gift_card', 'Gift cards')}
        {tabBtn('percent', 'Discount codes')}
      </div>

      {loadError && (
        <div style={{ ...card, marginBottom: 20, color: THEME.danger, fontSize: 13 }}>
          Couldn't load codes: {loadError}. If it says "permission denied", run
          <code> schema/migration_promo_codes_dashboard.sql</code> in Supabase's SQL editor.
        </div>
      )}

      {view === 'percent' ? (
        <>
          <NewDiscountCodeForm onCreated={load} />
          <div style={{ ...card, padding: 0, overflow: 'auto' }}>
            <table width="100%" style={{ borderCollapse: 'collapse' }}>
              <thead><tr style={{ background: THEME.cream2 }}>
                <th style={thStyle}>Code</th><th style={thStyle}>Off</th><th style={thStyle}>Used</th>
                <th style={thStyle}>Last day</th><th style={thStyle}>Status</th><th style={thStyle}>Note</th><th style={thStyle}></th>
              </tr></thead>
              <tbody>
                {visible.map((r) => {
                  const expired = r.expires_at && new Date(r.expires_at) <= new Date();
                  return (
                    <tr key={r.id} style={{ borderTop: `1px solid ${THEME.border}` }}>
                      <td style={{ ...tdStyle, fontWeight: 700, fontFamily: 'monospace', fontSize: 14 }}>{r.code}</td>
                      <td style={tdStyle}>{r.percent}%</td>
                      <td style={tdStyle}>{r.used_count}{r.max_uses != null ? ` / ${r.max_uses}` : ''} orders</td>
                      <td style={{ ...tdStyle, color: expired ? THEME.danger : THEME.text }}>
                        {r.expires_at ? new Date(r.expires_at).toLocaleDateString() + (expired ? ' (ended)' : '') : 'No end'}
                      </td>
                      <td style={tdStyle}><CodeStatusPill status={r.status} /></td>
                      <td style={{ ...tdStyle, color: THEME.textSoft, maxWidth: 200 }}>{r.note || ''}</td>
                      <td style={tdStyle}>
                        {r.status === 'active' && <Button variant="danger" onClick={() => setStatus(r, 'disabled')}>Turn off</Button>}
                        {r.status === 'disabled' && <Button variant="secondary" onClick={() => setStatus(r, 'active')}>Turn on</Button>}
                      </td>
                    </tr>
                  );
                })}
                {!visible.length && <tr><td colSpan={7} style={{ ...tdStyle, color: THEME.textSoft, textAlign: 'center', padding: 24 }}>No discount codes yet</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <>
          <div style={{ ...card, marginBottom: 20, display: 'flex', gap: 40, flexWrap: 'wrap' }}>
            <div><div style={{ fontSize: 12, color: THEME.textSoft, fontWeight: 700, textTransform: 'uppercase' }}>Sold on website</div>
              <div style={{ ...heading, fontSize: 24, color: THEME.terra }}>{sold.length}</div></div>
            <div><div style={{ fontSize: 12, color: THEME.textSoft, fontWeight: 700, textTransform: 'uppercase' }}>Total paid</div>
              <div style={{ ...heading, fontSize: 24, color: THEME.terra }}>{fmtMnt(soldTotal)}</div></div>
            <div><div style={{ fontSize: 12, color: THEME.textSoft, fontWeight: 700, textTransform: 'uppercase' }}>Not used yet</div>
              <div style={{ ...heading, fontSize: 24, color: THEME.terra }}>{rows.filter((r) => r.status === 'active').length}</div></div>
          </div>
          <NewGiftCardForm onCreated={load} />
          <label style={{ fontSize: 13, color: THEME.textMid, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10 }}>
            <input type="checkbox" checked={showUnpaid} onChange={(e) => setShowUnpaid(e.target.checked)} />
            Show unpaid attempts (someone opened the payment QR but didn't pay)
          </label>
          <div style={{ ...card, padding: 0, overflow: 'auto' }}>
            <table width="100%" style={{ borderCollapse: 'collapse' }}>
              <thead><tr style={{ background: THEME.cream2 }}>
                <th style={thStyle}>Code</th><th style={thStyle}>Package</th><th style={thStyle}>From → To</th>
                <th style={thStyle}>Buyer</th><th style={thStyle}>Paid</th><th style={thStyle}>Status</th><th style={thStyle}></th>
              </tr></thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.id} style={{ borderTop: `1px solid ${THEME.border}` }}>
                    <td style={{ ...tdStyle, fontWeight: 700, fontFamily: 'monospace', fontSize: 13 }}>
                      {r.code || '—'}
                      <div style={{ fontFamily: "'Nunito', sans-serif", fontWeight: 400, color: THEME.textSoft, fontSize: 12 }}>{fmtDate(r.activated_at || r.created_at)}</div>
                    </td>
                    <td style={tdStyle}>{TIER_SHORT[r.tier] || r.tier}</td>
                    <td style={tdStyle}>{r.from_name} → {r.to_name}</td>
                    <td style={{ ...tdStyle, color: THEME.textMid }}>
                      {r.buyer_phone || ''}{r.buyer_email ? <div style={{ fontSize: 12 }}>{r.buyer_email}</div> : null}
                      {!r.buyer_phone && !r.buyer_email && <span style={{ color: THEME.textSoft }}>{r.note || '—'}</span>}
                    </td>
                    <td style={tdStyle}>{fmtMnt(r.price_paid)}</td>
                    <td style={tdStyle}>
                      <CodeStatusPill status={r.status} />
                      {r.used_order_number && <div style={{ fontSize: 12, color: THEME.textSoft, marginTop: 4 }}>on {r.used_order_number}</div>}
                    </td>
                    <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                      {r.code && (
                        <Button variant="ghost" onClick={() => copyLink(r.code)}>{copied === r.code ? '✓ Copied' : 'Copy link'}</Button>
                      )}
                      {r.status === 'active' && <Button variant="danger" onClick={() => setStatus(r, 'disabled')}>Turn off</Button>}
                      {r.status === 'disabled' && <Button variant="secondary" onClick={() => setStatus(r, 'active')}>Turn on</Button>}
                    </td>
                  </tr>
                ))}
                {!visible.length && <tr><td colSpan={7} style={{ ...tdStyle, color: THEME.textSoft, textAlign: 'center', padding: 24 }}>No gift cards yet</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Weekly numbers: how far visitors get on the website, week by week.
// Website steps come from funnel_events (schema/migration_funnel_events.sql);
// orders started / paid and the Premium share come from orders.
// ─────────────────────────────────────────────────────────────────
const STATS_WEEKS = 8;

function weekStart(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));   // back to Monday
  return x;
}
function fmtWeek(d) {
  const end = new Date(d); end.setDate(end.getDate() + 6);
  const f = (x) => `${x.getMonth() + 1}/${x.getDate()}`;
  return `${f(d)} – ${f(end)}`;
}
function pct(a, b) {
  return b ? `${Math.round((a / b) * 100)}%` : '—';
}

function StatsPage() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => { load(); }, []);

  async function load() {
    const since = weekStart(new Date());
    since.setDate(since.getDate() - 7 * (STATS_WEEKS - 1));
    const [ev, ord] = await Promise.all([
      supabase.from('funnel_events').select('event, created_at').gte('created_at', since.toISOString()).limit(20000),
      supabase.from('orders').select('created_at, status, tier').gte('created_at', since.toISOString()).limit(5000),
    ]);
    if (ev.error || ord.error) {
      setError((ev.error || ord.error).message);
      return;
    }
    const weeks = [];
    for (let i = 0; i < STATS_WEEKS; i++) {
      const w = new Date(since); w.setDate(w.getDate() + 7 * i);
      weeks.push({ start: w, form: 0, built: 0, unsupported: 0, failed: 0, pkg: 0, started: 0, paid: 0, premium: 0 });
    }
    const find = (t) => {
      const ws = weekStart(t).getTime();
      return weeks.find((w) => w.start.getTime() === ws);
    };
    for (const e of ev.data) {
      const w = find(e.created_at); if (!w) continue;
      if (e.event === 'form_started') w.form++;
      else if (e.event === 'preview_built') w.built++;
      else if (e.event === 'preview_unsupported') w.unsupported++;
      else if (e.event === 'preview_failed' || e.event === 'preview_limited') w.failed++;
      else if (e.event === 'package_reached') w.pkg++;
    }
    for (const o of ord.data) {
      const w = find(o.created_at); if (!w) continue;
      w.started++;
      if (o.status !== 'pending_payment') {
        w.paid++;
        if (o.tier === 'premium') w.premium++;
      }
    }
    setError(null);
    setRows(weeks.reverse());
  }

  const th = { padding: '8px 10px', color: THEME.textMid, fontWeight: 700, textAlign: 'right', whiteSpace: 'nowrap' };
  const td = { padding: '8px 10px', textAlign: 'right', borderTop: `1px solid ${THEME.border}` };

  if (error) {
    return (
      <div style={card}>
        <p style={{ color: THEME.danger, marginBottom: 8 }}>Couldn't load the numbers: {error}</p>
        <p style={{ fontSize: 13, color: THEME.textSoft }}>
          If it says funnel_events doesn't exist, run schema/migration_funnel_events.sql in Supabase → SQL Editor once.
        </p>
      </div>
    );
  }
  if (!rows) return <p style={{ color: THEME.textSoft }}>Loading…</p>;

  return (
    <div style={card}>
      <p style={{ fontSize: 13, color: THEME.textSoft, marginBottom: 14, lineHeight: 1.6 }}>
        Newest week first, Monday to Sunday. Website steps are counted from Oct 22, 2026, when tracking started.
        "Orders started" includes unpaid checkouts; "Paid" is every other order, including ones added here by hand.
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse', background: '#fff' }}>
          <thead>
            <tr style={{ background: THEME.cream2 }}>
              <th style={{ ...th, textAlign: 'left' }}>Week</th>
              <th style={th}>Started form</th>
              <th style={th}>Previews</th>
              <th style={th} title="Name had a letter with no art yet">No art</th>
              <th style={th} title="Failed, service busy, or hourly limit reached">Preview failed</th>
              <th style={th}>Package step</th>
              <th style={th}>Orders started</th>
              <th style={th}>Paid</th>
              <th style={th}>Premium share</th>
              <th style={th} title="Paid orders ÷ visitors who started the form">Started → paid</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((w) => (
              <tr key={w.start.toISOString()}>
                <td style={{ ...td, textAlign: 'left', whiteSpace: 'nowrap' }}>{fmtWeek(w.start)}</td>
                <td style={td}>{w.form}</td>
                <td style={td}>{w.built}</td>
                <td style={td}>{w.unsupported}</td>
                <td style={td}>{w.failed}</td>
                <td style={td}>{w.pkg}</td>
                <td style={td}>{w.started}</td>
                <td style={{ ...td, fontWeight: 700 }}>{w.paid}</td>
                <td style={td}>{pct(w.premium, w.paid)}</td>
                <td style={td}>{pct(w.paid, w.form)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 14 }}>
        <Button variant="secondary" onClick={load}>Refresh</Button>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Printing: which books went to the China printer in which order
// (schema/migration_print_batches.sql). Paste the printer's message to
// log a batch, add the tracking number and arrival in UB later.
// "Needs attention" comes from the print_check view: paid books that
// never went to the printer, printed books whose order is unpaid or
// deleted, books printed twice, and shipments that are stuck.
// ─────────────────────────────────────────────────────────────────
const PRINT_SINCE = '2026-10-31T16:00:00Z';   // Nov 1, 2026 in Ulaanbaatar; batches are tracked from here

// Plain Latin spelling, the way the printer writes names (Дөлгөөннаран -> dulguunnaran)
const LATIN_SPELLING = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l',
  м: 'm', н: 'n', о: 'o', ө: 'u', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ү: 'u', ф: 'f', х: 'h', ц: 'ts',
  ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};
function nameKey(s) {
  const latin = (s || '').toLowerCase().split('').map((ch) => LATIN_SPELLING[ch] ?? ch).join('');
  return latin.replace(/kh/g, 'h').replace(/[^a-z]/g, '');
}
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}
// How far the printer's spelling is from the order's name (0 = same). Also
// tries the first word alone, so "Togtuun baby" still finds Тогтуун.
function nameDistance(printerName, childName) {
  const c = nameKey(childName);
  const full = nameKey(printerName);
  const first = nameKey(printerName.trim().split(/\s+/)[0]);
  return Math.min(editDistance(full, c), editDistance(first, c));
}

// "261206-335261222510196: Dulguunnaran 62, Manduul 44" (+ optional "DPK317266208959")
function parsePrinterMessage(text) {
  const out = { printerNo: '', date: '', tracking: '', items: [] };
  const no = text.match(/\b(\d{6})-\d{6,}\b/);
  if (no) {
    out.printerNo = no[0];
    out.date = `20${no[1].slice(0, 2)}-${no[1].slice(2, 4)}-${no[1].slice(4, 6)}`;
  }
  const tr = text.match(/\b[A-Z]{2,4}\d{9,}\b/);
  if (tr) out.tracking = tr[0];
  const rest = text.replace(no ? no[0] : '', ' ').replace(tr ? tr[0] : '', ' ');
  for (const part of rest.split(/[,\n;]+/)) {
    const m = part.replace(/^[\s:–-]+/, '').trim().match(/^(.+?)\s+(\d{2,3})$/);
    if (m) out.items.push({ printerName: m[1].trim(), pages: Number(m[2]) });
  }
  return out;
}

const todayStr = () => new Date().toLocaleDateString('en-CA');   // YYYY-MM-DD, local time

const CHECK_LABELS = {
  paid_not_sent: 'Paid, not sent to the printer',
  sent_not_paid: 'At the printer, but order not paid',
  sent_order_missing: 'At the printer, but order deleted',
  sent_twice: 'In two batches',
  no_tracking: 'No tracking number after 7 days',
  not_arrived: 'Not arrived in UB after 21 days',
};

function batchState(b) {
  if (b.arrived_date) return { key: 'arrived', label: 'Arrived in UB', color: '#4A8F5C' };
  if (b.tracking_no) return { key: 'transit', label: 'On the way', color: '#6B9E78' };
  return { key: 'waiting', label: 'Waiting to ship', color: THEME.gold };
}

function NewBatchForm({ orders, batchedNumbers, onSaved, onCancel }) {
  const [text, setText] = useState('');
  const [parsed, setParsed] = useState(null);
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ printerNo: '', date: todayStr(), tracking: '', cny: '', mnt: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const paid = orders.filter((o) => o.status !== 'pending_payment');
  const notYetSent = paid.filter((o) => !batchedNumbers.has(o.order_number));

  function readMessage() {
    const p = parsePrinterMessage(text);
    const used = new Set();
    const matched = p.items.map((it) => {
      const ranked = notYetSent
        .map((o) => ({ o, d: nameDistance(it.printerName, o.child_name) }))
        .sort((a, b) => a.d - b.d || new Date(a.o.created_at) - new Date(b.o.created_at));
      const limit = Math.max(2, Math.round(nameKey(it.printerName).length * 0.25));
      const best = ranked.find((r) => r.d <= limit && !used.has(r.o.order_number));
      if (best) used.add(best.o.order_number);
      return { ...it, orderNumber: best ? best.o.order_number : '', reprint: false, guess: best ? best.d > 0 : false };
    });
    setParsed(p);
    setRows(matched);
    setMeta((m) => ({ ...m, printerNo: p.printerNo || m.printerNo, date: p.date || m.date, tracking: p.tracking || m.tracking }));
    setError(null);
  }

  function setRow(i, patch) { setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch, guess: false } : r))); }

  async function save() {
    const missing = rows.filter((r) => !r.orderNumber && !r.reprint);
    if (!rows.length) { setError('No books found in the message. Each book should look like "Manduul 44".'); return; }
    if (missing.length) { setError(`Pick an order for ${missing.map((r) => r.printerName).join(', ')}, or tick Reprint.`); return; }
    const numbers = rows.filter((r) => r.orderNumber && !r.reprint).map((r) => r.orderNumber);
    if (new Set(numbers).size !== numbers.length) { setError('The same order is picked twice.'); return; }
    setSaving(true); setError(null);
    const { data: batch, error: e1 } = await supabase.from('print_batches').insert({
      printer_order_no: meta.printerNo.trim() || null,
      sent_date: meta.date || todayStr(),
      cny: meta.cny === '' ? null : Number(meta.cny),
      mnt_paid: meta.mnt === '' ? null : Number(meta.mnt),
      tracking_no: meta.tracking.trim() || null,
      shipped_date: meta.tracking.trim() ? todayStr() : null,
    }).select().single();
    if (e1) { setSaving(false); setError(e1.message); return; }
    const { error: e2 } = await supabase.from('print_batch_items').insert(rows.map((r) => ({
      batch_id: batch.id, order_number: r.orderNumber || null, printer_name: r.printerName,
      pages: r.pages, is_reprint: r.reprint,
    })));
    if (e2) {
      await supabase.from('print_batches').delete().eq('id', batch.id);
      setSaving(false); setError(e2.message); return;
    }
    if (numbers.length) {
      await supabase.from('orders').update({ status: 'sent_to_print' })
        .in('order_number', numbers).in('status', ['new', 'generating', 'ready']);
    }
    setSaving(false);
    onSaved();
  }

  const nameOf = (n) => orders.find((o) => o.order_number === n);
  const small = { ...inputStyle, marginBottom: 0, padding: '7px 10px', fontSize: 13 };

  return (
    <div style={{ ...card, marginBottom: 20 }}>
      <h2 style={{ ...heading, fontSize: 18, marginBottom: 12 }}>Add a printer order</h2>
      <label style={labelStyle}>Paste the printer's message</label>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4}
                placeholder={'261206-335261222510196: Dulguunnaran 62, Manduul 44'}
                style={{ ...inputStyle, fontFamily: 'monospace', resize: 'vertical' }} />
      <div style={{ display: 'flex', gap: 8, marginBottom: parsed ? 18 : 0 }}>
        <Button onClick={readMessage} disabled={!text.trim()}>Read message</Button>
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>

      {parsed && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 14 }}>
            <div><label style={labelStyle}>Printer order no.</label>
              <input style={small} value={meta.printerNo} onChange={(e) => setMeta({ ...meta, printerNo: e.target.value })} /></div>
            <div><label style={labelStyle}>Date sent</label>
              <input type="date" style={small} value={meta.date} onChange={(e) => setMeta({ ...meta, date: e.target.value })} /></div>
            <div><label style={labelStyle}>CNY</label>
              <input type="number" style={small} value={meta.cny} onChange={(e) => setMeta({ ...meta, cny: e.target.value })} /></div>
            <div><label style={labelStyle}>₮ paid</label>
              <input type="number" style={small} value={meta.mnt} onChange={(e) => setMeta({ ...meta, mnt: e.target.value })} /></div>
            <div><label style={labelStyle}>Tracking no. (if shipped)</label>
              <input style={small} value={meta.tracking} onChange={(e) => setMeta({ ...meta, tracking: e.target.value })} /></div>
          </div>

          <table width="100%" style={{ borderCollapse: 'collapse', marginBottom: 14 }}>
            <thead><tr style={{ background: THEME.cream2 }}>
              <th style={thStyle}>Printer wrote</th><th style={thStyle}>Pages</th><th style={thStyle}>Order</th><th style={thStyle}>Reprint</th>
            </tr></thead>
            <tbody>
              {rows.map((r, i) => {
                const o = nameOf(r.orderNumber);
                const choices = r.reprint ? paid : notYetSent;
                return (
                  <tr key={i} style={{ borderTop: `1px solid ${THEME.border}` }}>
                    <td style={{ ...tdStyle, fontWeight: 700 }}>{r.printerName}</td>
                    <td style={tdStyle}>{r.pages}</td>
                    <td style={tdStyle}>
                      <select value={r.orderNumber} onChange={(e) => setRow(i, { orderNumber: e.target.value })}
                              style={{ ...small, background: r.orderNumber ? (r.guess ? '#FFF6DA' : THEME.cream) : '#FBE3DD' }}>
                        <option value="">{r.reprint ? '— reprint, order unknown —' : '— pick the order —'}</option>
                        {choices.map((c) => (
                          <option key={c.order_number} value={c.order_number}>
                            {c.child_name} · {TIER_SHORT[c.tier] || c.tier} · {c.edition === 'new_year' ? 'New Year' : 'Classic'} · {c.order_number}
                          </option>
                        ))}
                      </select>
                      {o && r.guess && <div style={{ fontSize: 12, color: THEME.gold, marginTop: 4 }}>Closest name match — check it</div>}
                      {!r.orderNumber && !r.reprint && <div style={{ fontSize: 12, color: THEME.danger, marginTop: 4 }}>No paid order with this name is waiting to print</div>}
                    </td>
                    <td style={tdStyle}>
                      <input type="checkbox" checked={r.reprint} onChange={(e) => setRow(i, { reprint: e.target.checked })} />
                    </td>
                  </tr>
                );
              })}
              {!rows.length && <tr><td colSpan={4} style={{ ...tdStyle, color: THEME.textSoft }}>No books found. Each book should look like "Manduul 44".</td></tr>}
            </tbody>
          </table>
          {error && <p style={{ color: THEME.danger, fontSize: 13, marginBottom: 10 }}>{error}</p>}
          <Button onClick={save} disabled={saving}>{saving ? 'Saving…' : `Save batch (${rows.length} books)`}</Button>
          <p style={{ fontSize: 12, color: THEME.textSoft, marginTop: 10 }}>
            Saving sets these orders to "Sent to print". Orders already shipped or delivered keep their status.
          </p>
        </>
      )}
    </div>
  );
}

function BatchCard({ batch, ordersByNumber, onChanged, onOpenOrder }) {
  const [open, setOpen] = useState(batchState(batch).key !== 'arrived');
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({});
  const [error, setError] = useState(null);
  const st = batchState(batch);
  const items = [...(batch.print_batch_items || [])].sort((a, b) => a.id - b.id);

  function startEdit() {
    setForm({
      printer_order_no: batch.printer_order_no || '', sent_date: batch.sent_date || '', cny: batch.cny ?? '',
      mnt_paid: batch.mnt_paid ?? '', tracking_no: batch.tracking_no || '', arrived_date: batch.arrived_date || '',
      cargo_mnt: batch.cargo_mnt ?? '', notes: batch.notes || '',
    });
    setEditing(true); setError(null);
  }
  async function update(patch) {
    const { error } = await supabase.from('print_batches').update(patch).eq('id', batch.id);
    if (error) { setError(error.message); return false; }
    onChanged(); return true;
  }
  async function saveEdit() {
    const nul = (v) => (v === '' ? null : v);
    const tracking = form.tracking_no.trim() || null;
    const ok = await update({
      printer_order_no: nul(form.printer_order_no.trim()), sent_date: form.sent_date, cny: nul(form.cny),
      mnt_paid: nul(form.mnt_paid), tracking_no: tracking, arrived_date: nul(form.arrived_date),
      cargo_mnt: nul(form.cargo_mnt), notes: nul(form.notes.trim()),
      shipped_date: tracking ? (batch.shipped_date || todayStr()) : null,
    });
    if (ok) setEditing(false);
  }
  async function deleteBatch() {
    if (!window.confirm('Delete this batch? The orders themselves are not changed.')) return;
    const { error } = await supabase.from('print_batches').delete().eq('id', batch.id);
    if (error) setError(error.message); else onChanged();
  }
  const small = { ...inputStyle, marginBottom: 0, padding: '7px 10px', fontSize: 13 };
  const field = (key, label, type = 'text') => (
    <div><label style={labelStyle}>{label}</label>
      <input type={type} style={small} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></div>
  );

  return (
    <div style={{ ...card, padding: 20, marginBottom: 14 }}>
      <div onClick={() => setOpen(!open)} style={{ cursor: 'pointer', display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ ...heading, fontSize: 16 }}>
            {open ? '▾' : '▸'} {fmtDate(batch.sent_date + 'T00:00:00')} · <span style={{ fontFamily: 'monospace', fontSize: 14 }}>{batch.printer_order_no || 'no printer no.'}</span>
          </div>
          <div style={{ fontSize: 13, color: THEME.textMid, marginTop: 6 }}>
            {items.length} books · {batch.cny != null ? `${Number(batch.cny)} CNY · ` : ''}{fmtMnt(batch.mnt_paid)}
            {batch.tracking_no && <> · Tracking <span style={{ fontFamily: 'monospace' }}>{batch.tracking_no}</span></>}
            {batch.arrived_date && <> · Arrived {fmtDate(batch.arrived_date + 'T00:00:00')}</>}
            {batch.cargo_mnt != null && <> · Cargo {fmtMnt(batch.cargo_mnt)}</>}
          </div>
          {batch.notes && <div style={{ fontSize: 12, color: THEME.textSoft, marginTop: 4 }}>{batch.notes}</div>}
        </div>
        <span style={{ alignSelf: 'flex-start', fontFamily: "'Comfortaa', cursive", fontWeight: 700, fontSize: 11, padding: '5px 14px', borderRadius: 100, background: `${st.color}1A`, color: st.color, whiteSpace: 'nowrap' }}>{st.label}</span>
      </div>

      {open && (
        <div style={{ marginTop: 14 }}>
          <table width="100%" style={{ borderCollapse: 'collapse' }}>
            <tbody>
              {items.map((it) => {
                const o = ordersByNumber[it.order_number];
                return (
                  <tr key={it.id} style={{ borderTop: `1px solid ${THEME.border}` }}>
                    <td style={{ ...tdStyle, fontWeight: 700 }}>
                      {o ? o.child_name : it.printer_name}
                      {it.is_reprint && <span style={{ marginLeft: 8, fontSize: 11, color: THEME.gold }}>↺ reprint</span>}
                      {o && it.printer_name && <div style={{ fontWeight: 400, fontSize: 12, color: THEME.textSoft }}>printer: {it.printer_name}</div>}
                    </td>
                    <td style={tdStyle}>{it.pages ? `${it.pages} p` : ''}</td>
                    <td style={tdStyle}>
                      {it.order_number ? (
                        <a href="#" onClick={(e) => { e.preventDefault(); onOpenOrder(it.order_number); }}
                           style={{ color: THEME.terraDeep, fontFamily: 'monospace', fontSize: 12 }}>{it.order_number}</a>
                      ) : <span style={{ color: THEME.textSoft }}>—</span>}
                      {it.order_number && !o && <div style={{ fontSize: 12, color: THEME.danger }}>order not found</div>}
                    </td>
                    <td style={tdStyle}>{o ? `${TIER_SHORT[o.tier] || o.tier}` : ''}</td>
                    <td style={tdStyle}>{o && <EditionTag order={o} />}</td>
                    <td style={tdStyle}>{o && <StatusPill status={o.status} />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {editing ? (
            <div style={{ marginTop: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 12 }}>
                {field('printer_order_no', 'Printer order no.')}
                {field('sent_date', 'Date sent', 'date')}
                {field('cny', 'CNY', 'number')}
                {field('mnt_paid', '₮ paid', 'number')}
                {field('tracking_no', 'Tracking no.')}
                {field('arrived_date', 'Arrived in UB', 'date')}
                {field('cargo_mnt', 'Cargo to UB (₮)', 'number')}
                {field('notes', 'Note')}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button onClick={saveEdit}>Save</Button>
                <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
                <span style={{ flex: 1 }} />
                <Button variant="danger" onClick={deleteBatch}>Delete batch</Button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
              {!batch.tracking_no && (
                <Button variant="secondary" onClick={() => {
                  const t = window.prompt('Tracking number (e.g. DPK317266208959)');
                  if (t && t.trim()) update({ tracking_no: t.trim(), shipped_date: todayStr() });
                }}>Add tracking no.</Button>
              )}
              {!batch.arrived_date && (
                <Button variant="secondary" onClick={() => update({ arrived_date: todayStr() })}>Arrived in UB today</Button>
              )}
              <Button variant="ghost" onClick={startEdit}>Edit</Button>
            </div>
          )}
          {error && <p style={{ color: THEME.danger, fontSize: 13, marginTop: 8 }}>{error}</p>}
        </div>
      )}
    </div>
  );
}

function PrintingPage({ onOpenOrder }) {
  const [batches, setBatches] = useState(null);
  const [orders, setOrders] = useState([]);
  const [checks, setChecks] = useState([]);
  const [filter, setFilter] = useState('all');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState(null);
  const [qpay, setQpay] = useState(null);

  useEffect(() => { load(); }, []);

  // Asks QPay about every order still "Pending payment" from the last 30
  // days (website function netlify/functions/qpay-recheck.js). Any that
  // QPay says is paid becomes "New", exactly as if the callback had arrived.
  async function checkQPay() {
    let total = { checked: 0, found: [], errors: [] };
    setQpay({ ...total, running: true });
    const { data: { session } } = await supabase.auth.getSession();
    let next = null;
    for (let page = 0; page < 30; page++) {
      let res, body;
      try {
        res = await fetch(`${SITE_URL}/.netlify/functions/qpay-recheck`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
          body: JSON.stringify({ days: 30, next }),
        });
        body = await res.json();
      } catch (e) {
        setQpay({ ...total, running: false, error: e.message }); return;
      }
      if (!res.ok) { setQpay({ ...total, running: false, error: body.error || `error ${res.status}` }); return; }
      total = { checked: total.checked + body.checked, found: [...total.found, ...body.found], errors: [...total.errors, ...body.errors] };
      setQpay({ ...total, running: true });
      next = body.next;
      if (!next) break;
    }
    setQpay({ ...total, running: false, done: true });
    load();
  }

  async function load() {
    const [b, o, c] = await Promise.all([
      supabase.from('print_batches').select('*, print_batch_items(*)')
        .order('sent_date', { ascending: false }).order('id', { ascending: false }),
      supabase.from('orders').select('id, order_number, child_name, tier, edition, cover_color, status, created_at')
        .gte('created_at', PRINT_SINCE).order('created_at', { ascending: true }).limit(5000),
      supabase.from('print_check').select('*'),
    ]);
    const err = b.error || o.error || c.error;
    if (err) { setError(err.message); return; }
    setError(null);
    setBatches(b.data); setOrders(o.data); setChecks(c.data);
  }

  async function openOrder(orderNumber) {
    const { data } = await supabase.from('orders').select('*').eq('order_number', orderNumber).maybeSingle();
    if (data) onOpenOrder(data);
  }

  if (error) {
    return (
      <div style={card}>
        <p style={{ color: THEME.danger, marginBottom: 8 }}>Couldn't load printing: {error}</p>
        <p style={{ fontSize: 13, color: THEME.textSoft }}>
          If it says print_batches doesn't exist, run schema/migration_print_batches.sql in Supabase → SQL Editor once.
        </p>
      </div>
    );
  }
  if (!batches) return <p style={{ color: THEME.textSoft }}>Loading…</p>;

  const ordersByNumber = Object.fromEntries(orders.map((o) => [o.order_number, o]));
  const batchedNumbers = new Set(batches.flatMap((b) => (b.print_batch_items || [])
    .filter((i) => !i.is_reprint && i.order_number).map((i) => i.order_number)));
  const shown = batches.filter((b) => filter === 'all' || batchState(b).key === filter);
  const counts = { waiting: 0, transit: 0, arrived: 0 };
  batches.forEach((b) => { counts[batchState(b).key]++; });
  const chip = (key, label) => (
    <button type="button" onClick={() => setFilter(key)}
            style={{ ...buttonStyle(filter === key ? 'primary' : 'secondary'), padding: '7px 16px', fontSize: 12 }}>{label}</button>
  );

  return (
    <div>
      <div style={{ ...card, marginBottom: 20, borderColor: checks.length ? 'rgba(192,83,58,0.45)' : THEME.border }}>
        <h2 style={{ ...heading, fontSize: 18, marginBottom: 10 }}>
          {checks.length ? `Needs attention (${checks.length})` : '✓ Every paid book is with the printer'}
        </h2>
        {checks.length ? (
          <table width="100%" style={{ borderCollapse: 'collapse' }}>
            <tbody>
              {checks.map((c, i) => (
                <tr key={i} style={{ borderTop: `1px solid ${THEME.border}` }}>
                  <td style={{ ...tdStyle, color: THEME.danger, fontWeight: 700, whiteSpace: 'nowrap' }}>{CHECK_LABELS[c.issue] || c.issue}</td>
                  <td style={{ ...tdStyle, fontWeight: 700 }}>{c.child_name || ''}</td>
                  <td style={tdStyle}>
                    {c.order_number && (
                      <a href="#" onClick={(e) => { e.preventDefault(); openOrder(c.order_number); }}
                         style={{ color: THEME.terraDeep, fontFamily: 'monospace', fontSize: 12 }}>{c.order_number}</a>
                    )}
                    {c.printer_order_no && <div style={{ fontFamily: 'monospace', fontSize: 12, color: THEME.textSoft }}>{c.printer_order_no}</div>}
                  </td>
                  <td style={tdStyle}>{c.status && <StatusPill status={c.status} />}</td>
                  <td style={{ ...tdStyle, color: THEME.textSoft }}>{c.since ? fmtDate(c.since + 'T00:00:00') : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p style={{ fontSize: 13, color: THEME.textSoft }}>No paid orders are waiting to be sent, and no batch is stuck.</p>
        )}
        <div style={{ marginTop: 14, paddingTop: 14, borderTop: `1px solid ${THEME.border}` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <Button variant="secondary" onClick={checkQPay} disabled={qpay && qpay.running}>
              {qpay && qpay.running ? `Checking QPay… (${qpay.checked})` : 'Check QPay payments'}
            </Button>
            <span style={{ fontSize: 12, color: THEME.textSoft }}>
              Asks QPay about every order still "Pending payment" from the last 30 days, in case a payment confirmation never arrived.
            </span>
          </div>
          {qpay && qpay.error && (
            <p style={{ color: THEME.danger, fontSize: 13, marginTop: 10 }}>QPay check stopped: {qpay.error}</p>
          )}
          {qpay && qpay.done && (
            <div style={{ fontSize: 13, marginTop: 10 }}>
              {qpay.found.length ? (
                <p style={{ color: '#4A8F5C', fontWeight: 700 }}>
                  Found {qpay.found.length} paid: {qpay.found.map((f) => f.kind === 'order'
                    ? `${f.child_name} (${f.order_number})` : `gift card for ${f.to_name}`).join(', ')}.
                  {' '}Orders are now "New" and you got the usual order email for each.
                </p>
              ) : (
                <p style={{ color: THEME.textMid }}>Checked {qpay.checked} unpaid orders and gift cards — none of them were paid.</p>
              )}
              {qpay.errors.length > 0 && (
                <p style={{ color: THEME.danger }}>Couldn't check {qpay.errors.length}: {qpay.errors.map((e) => e.id).join(', ')}</p>
              )}
            </div>
          )}
        </div>
      </div>

      {adding ? (
        <NewBatchForm orders={orders} batchedNumbers={batchedNumbers}
                      onSaved={() => { setAdding(false); load(); }} onCancel={() => setAdding(false)} />
      ) : (
        <div style={{ marginBottom: 20 }}><Button onClick={() => setAdding(true)}>+ Add printer order</Button></div>
      )}

      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        {chip('all', `All (${batches.length})`)}
        {chip('waiting', `Waiting to ship (${counts.waiting})`)}
        {chip('transit', `On the way (${counts.transit})`)}
        {chip('arrived', `Arrived (${counts.arrived})`)}
      </div>
      {shown.map((b) => (
        <BatchCard key={b.id} batch={b} ordersByNumber={ordersByNumber} onChanged={load} onOpenOrder={openOrder} />
      ))}
      {!shown.length && <p style={{ color: THEME.textSoft }}>No batches here.</p>}
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState(null);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [showNewOrder, setShowNewOrder] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [page, setPage] = useState('orders');
  const animalNames = useAnimalNames();

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  if (!session) return <LoginScreen />;

  return (
    <div style={pageWrap}>
      <div style={{ maxWidth: 960, margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 28 }}>
          <h1 style={{ ...heading, fontSize: 30 }}>Amiya Publishing — {page === 'codes' ? 'Codes & gift cards' : page === 'stats' ? 'Weekly numbers' : page === 'printing' ? 'Printing' : 'Orders'}</h1>
          <div style={{ display: 'flex', gap: 6 }}>
            <Button variant={page === 'orders' ? 'primary' : 'ghost'} onClick={() => { setPage('orders'); setSelectedOrder(null); setShowNewOrder(false); }}>Orders</Button>
            <Button variant={page === 'printing' ? 'primary' : 'ghost'} onClick={() => setPage('printing')}>Printing</Button>
            <Button variant={page === 'codes' ? 'primary' : 'ghost'} onClick={() => setPage('codes')}>Codes & gift cards</Button>
            <Button variant={page === 'stats' ? 'primary' : 'ghost'} onClick={() => setPage('stats')}>Numbers</Button>
          </div>
        </div>
        {page === 'printing' ? (
          <PrintingPage onOpenOrder={(o) => { setShowNewOrder(false); setSelectedOrder(o); setPage('orders'); }} />
        ) : page === 'codes' ? (
          <CodesPage />
        ) : page === 'stats' ? (
          <StatsPage />
        ) : showNewOrder ? (
          <NewOrderForm
            onCreated={() => { setShowNewOrder(false); setRefreshKey((k) => k + 1); }}
            onCancel={() => setShowNewOrder(false)}
          />
        ) : selectedOrder ? (
          <OrderDetail
            key={`${selectedOrder.id}-${selectedOrder.child_name}`}
            order={selectedOrder}
            onChanged={(patch) => setSelectedOrder((o) => ({ ...o, ...patch }))}
            onBack={() => { setSelectedOrder(null); setRefreshKey((k) => k + 1); }}
            animalNames={animalNames}
          />
        ) : (
          <OrderList key={refreshKey} onSelect={setSelectedOrder} onNewOrder={() => setShowNewOrder(true)} />
        )}
      </div>
    </div>
  );
}
