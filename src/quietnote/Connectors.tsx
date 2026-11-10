import { useEffect, useId, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { Modal } from './Dialogs';
import { Icon } from './Icon';
import { calendarBlurb, categories, connectors, matchesConnector, serviceName, type Connector } from './catalog';
import { actionItems, issueFor, type Meeting } from './model';
import * as storage from './storage';
const message = (e: unknown) => String(e).replace(/^Error: /, '');
export function BrandMark({ connector: c, appIcon }: { connector: Connector; appIcon?: string }) {
  if (appIcon) return <img className="brand-mark app" src={appIcon} alt="" />;
  if (c.logo) return <span className="brand-mark logo" aria-hidden="true"><img src={c.logo} alt="" /></span>;
  return <span className="brand-mark" style={{ background: `#${c.color}` }} aria-hidden="true">{c.monogram}</span>;
}
/** Signing in through the browser: what to do there, with a way out of every in-between state. */
function SignInWait({ name, waiting, onCancel, onKey }: { name: string; waiting: storage.SigningIn | null; onCancel: () => void; onKey: () => void }) {
  const [copied, setCopied] = useState('');
  async function copy(text: string, what: string) {
    try { await writeText(text); setCopied(what); window.setTimeout(() => setCopied(''), 1500); } catch { setCopied(''); }
  }
  const open = () => void storage.openLink(waiting!.url).catch(() => { /* Copy link is right there. */ });
  const cancel = <button type="button" className="text-button" onClick={onCancel}>Cancel</button>;
  if (!waiting) return <div className="sign-in-wait" role="status"><p>Starting to sign in to {name}…</p><div className="token-field">{cancel}</div></div>;
  if (waiting.code) return <div className="sign-in-wait" role="status">
    <p>Enter this code on {name}:</p>
    <p className="device-code" aria-label={`Code ${waiting.code}`}>{waiting.code}</p>
    <div className="token-field">{cancel}<button type="button" className="secondary" onClick={() => { void copy(waiting.code!, 'code'); open(); }}>{copied === 'code' ? 'Code copied' : `Copy code and open ${name}`}</button></div>
    <p className="connector-note">Waiting for you to enter it. Access is kept in your macOS Keychain. <button type="button" className="text-button" onClick={onKey}>Use a key instead</button></p>
  </div>;
  return <div className="sign-in-wait" role="status">
    <p>{waiting.opened ? `Finish signing in to ${name} in your browser. QuietNote picks up when you’re done.` : `Couldn’t open your browser. Copy the sign-in link into your browser, or try again.`}</p>
    <div className="token-field">{cancel}<button type="button" className="text-button" onClick={() => void copy(waiting.url, 'link')}><Icon name="copy" size={13} />{copied === 'link' ? 'Copied' : 'Copy link'}</button><button type="button" className="secondary" onClick={open}>{waiting.opened ? 'Reopen browser' : 'Open browser'}</button></div>
    <p className="connector-note">Access is kept in your macOS Keychain, never on a QuietNote server. <button type="button" className="text-button" onClick={onKey}>Use a key instead</button></p>
  </div>;
}
function ConnectorRow({ connector: c, appIcon, account, builtIn, signIn, onChange }: { connector: Connector; appIcon?: string; account?: { account: string }; builtIn: boolean; signIn: boolean; onChange: (service: storage.Service, account?: { account: string }) => void }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState(false);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Signing in through the browser: null while it starts, then what to do there.
  const [signing, setSigning] = useState(false);
  const [waiting, setWaiting] = useState<storage.SigningIn | null>(null);
  const stopped = useRef(false);
  useEffect(() => { if (form) input.current?.focus(); }, [form]);
  async function browserSignIn(service: storage.Service) {
    setSigning(true); setWaiting(null); setError(''); setForm(false); stopped.current = false;
    let unlisten: (() => void) | undefined;
    try {
      unlisten = await listen<storage.SigningIn>('quietnote://sign-in', e => { if (e.payload.service === service) setWaiting(e.payload); });
      onChange(service, await storage.signIn(service));
    } catch (e) { if (!stopped.current) setError(message(e)); }
    finally { unlisten?.(); setSigning(false); }
  }
  // Cancelling (or switching to a key) stops waiting in Rust; the sign-in then ends quietly.
  const stopSignIn = (then?: () => void) => { stopped.current = true; void storage.cancelSignIn(c.service!); setSigning(false); then?.(); };
  async function connect(service: storage.Service) {
    setBusy(true); setError('');
    try { const connected = await storage.connect(service, token); setToken(''); setForm(false); onChange(service, connected); }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  async function disconnect(service: storage.Service) {
    setBusy(true); setError('');
    try { await storage.disconnect(service); onChange(service); }
    catch (e) { setError(`Couldn’t disconnect ${c.name}. ${message(e)}`); setBusy(false); }
  }
  const action = builtIn ? <span className="connector-state">Built in</span>
    : !c.service ? <span className="connector-state">Planned</span>
    : account ? <button className="text-button" disabled={busy} onClick={() => void disconnect(c.service!)}>Disconnect</button>
    : !storage.desktop ? <button className="secondary" disabled>Desktop only</button>
    : !form && !signing && <button className="secondary" onClick={() => signIn ? void browserSignIn(c.service!) : setForm(true)}>{error && signIn ? 'Try again' : 'Connect'}</button>;
  return <li className={`connector ${form ? 'expanded' : ''}`}>
    <div className="connector-row"><BrandMark connector={c} appIcon={appIcon} /><div className="connector-text"><strong>{c.name}</strong><span>{account ? `Connected as ${account.account}` : c.blurb}</span></div>{action}</div>
    {form && c.service && c.setup && <form className="token-form" onSubmit={e => { e.preventDefault(); if (token.trim()) void connect(c.service!); }}>
      <p>{c.setup.hint} <button type="button" className="text-button" onClick={() => void storage.openLink(c.setup!.url)}>Create a key<Icon name="open" size={13} /></button></p>
      <div className="token-field">
        <label htmlFor={id} className="sr-only">{c.name} key</label>
        <input id={id} ref={input} type="password" autoComplete="off" spellCheck={false} placeholder="Paste your key" value={token} aria-invalid={Boolean(error)} onChange={e => { setToken(e.target.value); setError(''); }} />
        <button type="button" className="text-button" disabled={busy} onClick={() => { setForm(false); setToken(''); setError(''); }}>Cancel</button>
        <button type="submit" className="secondary" disabled={busy || !token.trim()}>{busy ? 'Checking…' : 'Connect'}</button>
      </div>
      <p className="connector-note">QuietNote checks the key with {c.name}, then keeps it in your macOS Keychain.</p>
    </form>}
    {signing && <SignInWait name={c.name} waiting={waiting} onCancel={() => stopSignIn()} onKey={() => stopSignIn(() => setForm(true))} />}
    {error && <p className="field-error" role="alert">{error}{signIn && !form && <> <button type="button" className="text-button" onClick={() => { setError(''); setForm(true); }}>Use a key instead</button></>}</p>}
  </li>;
}
export function ConnectionsDialog({ detectsCalls = false, calendarOn = false, connections, onChange, onClose }: { detectsCalls?: boolean; calendarOn?: boolean; connections: storage.Connections; onChange: (next: storage.Connections) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [appIcons, setAppIcons] = useState<Record<string, string>>({});
  const [signIns, setSignIns] = useState<storage.Service[]>([]);
  useEffect(() => { storage.appIcons().then(setAppIcons).catch(() => { /* Letter tiles stand in. */ }); }, []);
  useEffect(() => { storage.signInServices().then(setSignIns).catch(() => { /* Keys still connect. */ }); }, []);
  // Whether this Mac's calendars can be read (without asking), so the calendar entries are built in.
  const [calendars, setCalendars] = useState(false);
  useEffect(() => { storage.calendarAccess(false).then(a => setCalendars(a !== 'unavailable')).catch(() => { /* They stay planned. */ }); }, []);
  const shown = connectors.filter(c => matchesConnector(c, query));
  const isConnected = (c: Connector) => Boolean(c.service && connections[c.service]);
  const groups = [['Connected', shown.filter(isConnected)] as const, ...categories.map(name => [name, shown.filter(c => c.category === name && !isConnected(c))] as const)].filter(([, list]) => list.length);
  const change = (service: storage.Service, account?: { account: string }) => {
    const next = { ...connections };
    if (account) next[service] = account; else delete next[service];
    onChange(next);
  };
  return <Modal title="Connections" onEscape={onClose} onOutside={onClose} className="wide connections">
    <p className="lede">Connect only the services you use. QuietNote never joins your calls, and nothing leaves this Mac until you choose to send it.</p>
    <label className="search-field"><Icon name="search" size={16} /><input type="search" data-autofocus aria-label="Search connections" placeholder="Search connections" value={query} onChange={e => setQuery(e.target.value)} /></label>
    <div className="connector-groups">
      {groups.map(([name, list]) => <section key={name} aria-label={name}><h3>{name}</h3><ul>{list.map(c => <ConnectorRow key={c.id} connector={c.calendar && calendars ? { ...c, blurb: calendarBlurb(calendarOn) } : c} appIcon={c.app && appIcons[c.id]} account={c.service && connections[c.service]} builtIn={Boolean(c.detects && detectsCalls || c.calendar && calendars)} signIn={Boolean(c.service && signIns.includes(c.service))} onChange={change} />)}</ul></section>)}
      {!groups.length && <p className="subtle" role="status">No connections match “{query.trim()}”.</p>}
      <p className="connector-note directory-note">{signIns.length ? 'Services sign in through your browser, and access is kept in your macOS Keychain, never on a QuietNote server.' : 'Planned services that need a sign-in will sign in through your browser and keep access on this Mac, never on a QuietNote server.'}</p>
    </div>
    <button className="icon-button modal-close" aria-label="Close" onClick={onClose}><Icon name="close" size={16} /></button>
  </Modal>;
}
export type IssueLink = { index: number; label: string; url: string };
export function SendDialog({ meeting, connections, lastTargets, onSent, onClose }: {
  meeting: Meeting; connections: storage.Connections; lastTargets: Partial<Record<storage.Service, string>>;
  onSent: (service: storage.Service, target: string, links: IssueLink[]) => Promise<boolean>; onClose: () => void;
}) {
  const id = useId();
  const services = (['linear', 'github'] as const).filter(s => connections[s]);
  const [items] = useState(() => actionItems(meeting.markdown).filter(a => !a.done && !a.link));
  const [service, setService] = useState<storage.Service>(services[0]);
  const [targets, setTargets] = useState<storage.Target[] | null>(null);
  const [target, setTarget] = useState('');
  const [chosen, setChosen] = useState(() => new Set(items.map(a => a.index)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState<{ text: string; sent: storage.Sent }[] | null>(null);
  const [links, setLinks] = useState<IssueLink[]>([]);
  const [linksSaved, setLinksSaved] = useState(true);
  const remembered = useRef(lastTargets);
  useEffect(() => {
    let cancelled = false;
    setTargets(null); setTarget(''); setError('');
    storage.connectorTargets(service).then(list => {
      if (cancelled) return;
      const saved = remembered.current[service];
      setTargets(list); setTarget(list.some(t => t.id === saved) ? saved! : list[0]?.id ?? '');
    }).catch(e => { if (!cancelled) { setTargets([]); setError(`Couldn’t load from ${serviceName(service)}. ${message(e)}`); } });
    return () => { cancelled = true; };
  }, [service]);
  const picked = items.filter(a => chosen.has(a.index));
  const kind = service === 'linear' ? 'Team' : 'Repository';
  async function send() {
    setBusy(true); setError('');
    try {
      const sent = await storage.sendIssues(service, target, picked.map(a => issueFor(a, meeting.metadata)));
      const created = picked.flatMap((a, i) => sent[i]?.label && sent[i]?.url ? [{ index: a.index, label: sent[i].label!, url: sent[i].url! }] : []);
      setLinks(created);
      setResults(picked.map((a, i) => ({ text: a.text, sent: sent[i] ?? { label: null, url: null, error: 'No response for this item.' } })));
      try { setLinksSaved(await onSent(service, target, created)); }
      catch { setLinksSaved(false); }
    } catch (e) { setError(`Couldn’t send to ${serviceName(service)}. ${message(e)}`); }
    finally { setBusy(false); }
  }
  async function retryLinks() {
    setBusy(true);
    try { setLinksSaved(await onSent(service, target, links)); }
    catch { setLinksSaved(false); }
    finally { setBusy(false); }
  }
  return <Modal title={results ? `Sent to ${serviceName(service)}` : 'Send action items'} onEscape={busy ? undefined : onClose} className="send-dialog">
    {results ? <>
      <ul className="send-results">{results.map((r, i) => <li key={i} className={r.sent.error ? 'failed' : ''}><Icon name={r.sent.error ? 'info' : 'check'} size={15} /><span><span className="action-text">{r.text}</span>
        {r.sent.error ? <span className="field-error">{r.sent.error}</span> : <button className="action-link" onClick={() => void storage.openLink(r.sent.url!)}>{r.sent.label}</button>}</span></li>)}</ul>
      {!linksSaved && <p className="field-error" role="alert">The issues were created, but their links haven’t been saved to this meeting. Retry saving the links before closing QuietNote.</p>}
      <div className="modal-actions">{!linksSaved && <button className="secondary" disabled={busy} onClick={() => void retryLinks()}>{busy ? 'Saving…' : 'Retry saving links'}</button>}<button className="primary" disabled={busy} onClick={onClose}>Done</button></div>
    </> : <form onSubmit={e => { e.preventDefault(); if (target && picked.length) void send(); }}>
      {services.length > 1 && <div className="field"><label htmlFor={`${id}-service`}>Send to</label><select id={`${id}-service`} value={service} disabled={busy} onChange={e => setService(e.target.value as storage.Service)}>{services.map(s => <option key={s} value={s}>{serviceName(s)}</option>)}</select></div>}
      <div className="field"><label htmlFor={`${id}-target`}>{kind}</label><select id={`${id}-target`} value={target} disabled={busy || !targets?.length} onChange={e => setTarget(e.target.value)}>
        {targets === null ? <option value="">Loading…</option> : targets.length ? targets.map(t => <option key={t.id} value={t.id}>{t.name}</option>) : <option value="">None available</option>}
      </select></div>
      {targets?.length === 0 && !error && <p className="connector-note">This key can’t see any {service === 'linear' ? 'teams' : 'repositories with issues'}.</p>}
      <fieldset className="send-items"><legend>Action items</legend>{items.map(a => <label key={a.index} className="send-item">
        <input type="checkbox" checked={chosen.has(a.index)} disabled={busy} onChange={() => setChosen(set => { const next = new Set(set); if (!next.delete(a.index)) next.add(a.index); return next; })} />
        <span><span className="action-text">{a.text}</span>{a.owner && <span className="action-owner">{a.owner}</span>}</span>
      </label>)}</fieldset>
      <p className="connector-note">Sends each item’s text and owner, plus this meeting’s title, date and project. Nothing else leaves this device.</p>
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="modal-actions"><button type="button" className="secondary" disabled={busy} onClick={onClose}>Cancel</button><button type="submit" className="primary" disabled={busy || !target || !picked.length}>{busy ? 'Sending…' : `Create ${picked.length} ${picked.length === 1 ? 'issue' : 'issues'}`}</button></div>
    </form>}
  </Modal>;
}
