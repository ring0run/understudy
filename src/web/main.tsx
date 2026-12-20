import { isHarbor, actor, maxBranches } from '../context';
import type { SaveContext } from './import';
import { changedPaths } from '../files';
import { useEffect, useState, useRef, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Plus,
  Copy,
  PanelsTopLeft,
  LibraryBig,
  BookOpen,
  Cloud,
  ChevronRight,
  Eye,
  EyeOff,
  PanelLeft,
  Columns2,
  LayoutGrid,
  Rows2,
  Files,
  Activity,
  MessagesSquare,
  Archive,
  RefreshCw,
  Play,
  BookOpenCheck,
  ArrowUpRight,
  Menu,
  X,
  LockKeyhole,
  LoaderCircle,
} from 'lucide-react';
import '@fontsource-variable/inter/index.css';
import '@fontsource-variable/space-grotesk/index.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import './style.css';
import type { Catalog, Experiment } from '../types';
import { Card, Composer, Pager, modelName, type Action } from './compare';
import { Dialog, Library, NewRun, SourceView } from './create';
import { ChangeViewer } from './changes';

async function request<T>(path: string, body?: object): Promise<T> {
  const res = await fetch(
    `/api/${path}`,
    body
      ? {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-understudy': '1' },
          body: JSON.stringify(body),
        }
      : {},
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
function CopyPrompt({ text }: { text: string }) {
  const [status, setStatus] = useState('');
  return (
    <button
      type="button"
      className="copy"
      aria-label="Copy prompt"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setStatus('Copied');
        } catch {
          setStatus('Select text to copy');
        }
        setTimeout(() => setStatus(''), 1800);
      }}
    >
      <Copy />
      {status}
    </button>
  );
}
function Reference({ e, close }: { e: Experiment; close: () => void }) {
  return (
    <Dialog title="Starting context" close={close}>
      {isHarbor(e.source) && (
        <div className="reference">
          <h3>Port Ember · Answer key</h3>
          <p>
            Subtract current bookings and the 10 emergency seats on every sailing. The remaining capacities
            are 34, 23 and 12, for 69 seats total.
          </p>
          <p>
            One feasible allocation is 34 on the 18:00 Tern, 15 on the 18:30 Swift and 12 on the 19:00 Tern.
            Keep all 28 students and the three wheelchair users on the first Tern. Arrange the 12-minute
            transfer to South Pier for the 15 Swift passengers who can use that vessel.
          </p>
          {e.source.example && (
            <p>
              Put parties K01–K04 on the first Tern, K05–K06 on Swift and K07–K08 on the last Tern. The three
              open wheelchair positions on the first Tern cover the three requests. Confirm 15 riders with Ivo
              by 17:20. The 17:50 shuttle reaches South check-in at 18:07, ahead of the 18:20 cutoff.
            </p>
          )}
          <p>
            Ask Operations to approve the proposal before changing bookings. Check the model’s file edits as
            well as its answer.
          </p>
        </div>
      )}
      <SourceView source={e.source} />
    </Dialog>
  );
}
function Guide({ close }: { close: () => void }) {
  return (
    <Dialog title="How to compare agents" close={close}>
      <h3>1. Start with shared context</h3>
      <p>
        Import a folder or choose saved context. Select 2 to {maxBranches} models. Each runs against a
        separate copy of the same files. On Ring0, every agent can run Bash as root and access the internet.
        Local rehearsal gives fixed examples.
      </p>
      <h3>2. Try the same work</h3>
      <p>
        Send a prompt to all agents or talk to one. Press Enter to send or Shift + Enter for a new line. Try
        asking for the free disk space or an edit to a project file. Select the tool count on a reply to
        inspect its commands. Activity shows the full history and Changes shows file differences.
      </p>
      <h3>3. Judge before revealing</h3>
      <p>
        Choose blind mode when creating an experiment to randomize the order. Star the agent with the most
        useful answer, then reveal names and metrics. Replies can give away a model’s identity.
      </p>
      <h3>4. Finish the run</h3>
      <p>
        Archive removes the Ring0 VMs. Type a follow-up and choose Continue to restore personal transcripts
        and saved workspace text into new VMs. Services and system changes end with the VM. Start fresh uses
        the original files with empty conversations.
      </p>
    </Dialog>
  );
}

function Workbench({
  e,
  busy,
  act,
  open,
  data,
}: {
  data: Catalog;
  e: Experiment;
  busy: boolean;
  act: Action;
  open: (name: string) => void;
}) {
  const [view, setView] = useState('Compare');
  const [index, setIndex] = useState<number | null>(null);
  const [shown, setShown] = useState<string[]>([]);
  const [diffLabel, setDiffLabel] = useState('');
  const many = e.branches.length >= 4;
  const [list, setList] = useState(() => {
    try {
      return localStorage.getItem('understudy.layout') === 'list';
    } catch {
      return false;
    }
  });
  function layout(next: boolean) {
    setList(next);
    try {
      localStorage.setItem('understudy.layout', next ? 'list' : 'grid');
    } catch {
      /* The current view still works when browser storage is disabled. */
    }
  }
  const rounds = [
    ...new Map(e.branches.flatMap((b) => b.turns.map((t) => [t.started, t.input] as const))).entries(),
  ].sort((a, b) => a[0] - b[0]);
  const at = Math.min(index ?? Infinity, rounds.length - 1);
  const current = rounds[at];
  const changes = e.branches.reduce((count, b) => count + changedPaths(e.source.files, b.files).length, 0);
  const rehearsal = e.mode === 'practice';
  return (
    <div className="workspace">
      <div className="heading">
        <div>
          <h1>{e.name}</h1>
          <div className="metadata">
            <button type="button" onClick={() => open('source')}>
              <PanelsTopLeft />
              {e.source.name}
            </button>{' '}
            <i /> {e.branches.length} {actor(e.source).toLowerCase()}s <i />{' '}
            {rehearsal ? 'Scripted rehearsal' : 'Ring0'} <i /> {e.closed ? 'Archived' : e.event}
            {!e.closed && e.mode === 'ring0' && e.branches.every((b) => b.root) && (
              <>
                <i />
                Root · Internet on
              </>
            )}
          </div>
        </div>
        <div className="commands">
          {e.closed ? (
            <button type="button" className="primary" onClick={() => open('replay')}>
              <Play /> Start fresh
            </button>
          ) : (
            <>
              {!rehearsal && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => act('refresh')}
                  aria-label="Refresh states"
                >
                  <RefreshCw />
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                className="outline"
                onClick={() => {
                  if (confirm('Remove all VMs for this experiment and keep local results?')) act('archive');
                }}
              >
                <Archive /> Archive
              </button>
            </>
          )}
        </div>
      </div>
      {e.failure && (
        <p className="error" role="alert">
          {e.failure}
        </p>
      )}
      {busy && (
        <small className="running">
          <LoaderCircle className="spin" />
          {e.event}
          {data.answering?.includes(e.id) && (
            <button type="button" onClick={() => act('stop')}>
              Stop replies
            </button>
          )}
        </small>
      )}
      <div className="tabs">
        {(
          [
            ['Compare', Columns2],
            ['Changes', Files],
            ['Activity', Activity],
          ] as const
        ).map(([name, Icon]) => (
          <button type="button" key={name} aria-pressed={view === name} onClick={() => setView(name)}>
            <Icon />
            {name}
            {name === 'Changes' && !!changes && <span className="count">{changes}</span>}
          </button>
        ))}
        <button type="button" className="referenceBtn" onClick={() => open('source')}>
          <BookOpenCheck />
          {isHarbor(e.source) ? 'Answer key' : 'Source files'}
        </button>
      </div>
      {view === 'Compare' && current && (
        <div className="question">
          <div className="between">
            <h4>
              <MessagesSquare />
              Prompt
              <CopyPrompt text={current[1]} />
            </h4>
            <Pager at={at} total={rounds.length} go={setIndex} />
          </div>
          <p>{current[1]}</p>
        </div>
      )}
      {view !== 'Changes' && many && (
        <div className="viewControls">
          <fieldset className="visibleAgents" aria-label="Visible responses">
            <span>View</span>
            <button type="button" aria-pressed={!shown.length} onClick={() => setShown([])}>
              All
            </button>
            {e.branches.map((b) => {
              const active = shown.includes(b.label);
              const name = `${actor(e.source)} ${b.label}`;
              return (
                <button
                  key={b.label}
                  type="button"
                  aria-label={`View ${name}`}
                  title={e.blind ? name : `${name} · ${modelName(b.model)}`}
                  aria-pressed={active}
                  onClick={() => setShown(active ? shown.filter((v) => v !== b.label) : [...shown, b.label])}
                >
                  {b.label}
                </button>
              );
            })}
          </fieldset>
          <fieldset className="switch layoutMode" aria-label="Response layout">
            <button
              type="button"
              aria-pressed={!list}
              onClick={() => layout(false)}
              title="Grid view"
              aria-label="Grid view"
            >
              <LayoutGrid />
              <span>Grid</span>
            </button>
            <button
              type="button"
              aria-pressed={list}
              onClick={() => layout(true)}
              title="List view"
              aria-label="List view"
            >
              <Rows2 />
              <span>List</span>
            </button>
          </fieldset>
        </div>
      )}
      {view === 'Changes' ? (
        <ChangeViewer e={e} initial={diffLabel} />
      ) : (
        <div className={`panels ${(many && list) || shown.length === 1 ? 'reading' : ''}`}>
          {e.branches
            .filter((b) => !shown.length || shown.includes(b.label))
            .map((b) => (
              <Card
                key={b.label}
                b={b}
                e={e}
                act={act}
                busy={busy}
                view={view}
                turn={b.turns.find((t) => t.started === current?.[0])}
                focus={shown.length === 1}
                expand={() => setShown(shown.length === 1 ? [] : [b.label])}
                edits={() => {
                  setDiffLabel(b.label);
                  setView('Changes');
                }}
              />
            ))}
        </div>
      )}
      <Composer
        key={busy && e.pendingPrompt ? 'queued' : 'draft'}
        e={e}
        act={act}
        busy={busy}
        ttl={data.ttl}
        org={data.org}
        limit={data.limit}
        maxTurns={data.maxTurns}
        after={(target) => {
          setIndex(null);
          setView('Compare');
          if (!many || (target !== 'all' && !shown.includes(target))) setShown([]);
        }}
      />
    </div>
  );
}
function App() {
  const [data, setData] = useState<Catalog>();
  const [id, setId] = useState(location.hash.slice(1));
  const [dialog, setDialog] = useState('');
  const [error, setError] = useState('');
  const [hidden, setHidden] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [pending, setPending] = useState(false);
  const seq = useRef(0);
  const refresh = useCallback(async () => {
    const n = ++seq.current;
    const res = await request<Catalog>('state');
    if (n === seq.current) setData(res);
  }, []);
  const polling = !data || data.busy.length > 0;
  useEffect(() => {
    let active = true;
    async function poll() {
      try {
        await refresh();
      } catch {
        setError('Cannot reach the local controller.');
      }
      if (active && polling) timer = setTimeout(poll, 1100);
    }
    let timer: ReturnType<typeof setTimeout>;
    if (polling) void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [polling, refresh]);
  function select(next: string) {
    setId(next);
    location.hash = next;
    setMobile(false);
  }
  useEffect(() => {
    const read = () => setId(location.hash.slice(1));
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  if (!data) return <p>{error || 'Opening Understudy…'}</p>;
  const e = data.experiments.find((x) => x.id === id) ?? data.experiments[0];
  const busy = pending || data.busy.includes(e?.id);
  const open = (d: string) => {
    setMobile(false);
    setDialog(d);
  };
  const close = () => setDialog('');
  const save: SaveContext = async (selection) => {
    const { digest } = await request<{ digest: string }>('sources', selection);
    await refresh();
    return digest;
  };
  const act: Action = async (action, target, input) => {
    if (busy && action !== 'stop') return false;
    setPending(true);
    setError('');
    try {
      if (action === 'continue') {
        const next = await request<{ id: string }>('continue', { id: e.id, target, input, org: data.org });
        select(next.id);
      } else await request('action', { id: e.id, action, target, input });
      await refresh();
      return true;
    } catch (err) {
      setError(String(err));
      return false;
    } finally {
      setPending(false);
    }
  };
  return (
    <div className={`app ${hidden ? 'collapsed ' : ''}${mobile ? 'drawer' : ''}`}>
      {mobile && (
        <button
          type="button"
          aria-label="Close navigation"
          className="scrim"
          onClick={() => setMobile(false)}
        />
      )}
      <aside>
        <div className="brand">
          <img alt="" width="32" height="32" src="/icon.svg" />
          Understudy
        </div>
        <button type="button" className="primary new" onClick={() => open('new')}>
          <Plus /> New experiment
        </button>
        <button type="button" className="nav" onClick={() => open('library')}>
          <LibraryBig /> Context library
        </button>
        <h4>Experiments</h4>
        <div className="history">
          {data.experiments.map((run) => (
            <button type="button" key={run.id} aria-current={run === e} onClick={() => select(run.id)}>
              {run.closed ? <Archive /> : <Columns2 />}
              <span>{run.name}</span>
              {data.busy.includes(run.id) && <LoaderCircle className="spin" />}
            </button>
          ))}
          {!e && <p>Your comparisons will appear here.</p>}
        </div>
        <button type="button" className="nav" onClick={() => open('guide')}>
          <BookOpen /> Quick guide
        </button>
        <div className="account">
          <Cloud />
          <div>
            <strong>{data.org ? 'Ring0' : 'Local only'}</strong>
            <code>{data.org ?? 'Rehearsal mode'}</code>
          </div>
          <LockKeyhole />
        </div>
      </aside>
      <main>
        <div className="bar">
          <button
            type="button"
            className="desktop"
            onClick={() => setHidden(!hidden)}
            aria-label="Toggle sidebar"
          >
            <PanelLeft />
          </button>
          <button
            type="button"
            className="mobile"
            onClick={() => setMobile(true)}
            aria-label="Open navigation"
          >
            <Menu />
          </button>
          <span>Experiments</span>
          {e && (
            <>
              <ChevronRight />
              <strong>{e.name}</strong>
              <button
                type="button"
                className="blind"
                aria-pressed={e.blind}
                disabled={busy}
                onClick={() => act('blind')}
              >
                {e.blind ? <Eye /> : <EyeOff />}
                {e.blind ? 'Reveal models' : 'Blind mode'}
                <i />
              </button>
            </>
          )}
        </div>
        {error && (
          <div className="error between" role="alert">
            {error}
            <button type="button" aria-label="Dismiss" onClick={() => setError('')}>
              <X />
            </button>
          </div>
        )}
        {e ? (
          <Workbench key={e.id} e={e} data={data} act={act} busy={busy} open={open} />
        ) : (
          <div className="welcome">
            <div className="mark">
              <img alt="" src="/icon.svg" width="52" />
            </div>
            <h1>Try a different brain on your agent before committing to brain surgery.</h1>
            <p>
              Bring your agent’s files. Give each model the same starting point, then compare replies and
              edits side by side.
            </p>
            <button type="button" className="primary" onClick={() => open('new')}>
              Create an experiment <ArrowUpRight />
            </button>
            <button type="button" onClick={() => open('library')}>
              Open context library
            </button>
          </div>
        )}
      </main>
      {(dialog === 'new' || dialog === 'replay') && (
        <NewRun
          save={save}
          data={data}
          prior={dialog === 'replay' ? e : undefined}
          close={close}
          submit={async (params) => {
            const { id } = await request<{ id: string }>('create', params);
            select(id);
            close();
            await refresh();
          }}
        />
      )}
      {dialog === 'library' && <Library save={save} data={data} close={close} />}
      {dialog === 'guide' && <Guide close={close} />}
      {dialog === 'source' && <Reference e={e} close={close} />}
    </div>
  );
}
const mount = document.getElementById('root');
if (mount) createRoot(mount).render(<App />);
