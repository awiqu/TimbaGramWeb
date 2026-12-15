import { ArticleSettings } from './ArticleSettings';
import { useEffect, useState } from 'react';
import { autopostSchema, type AutoChannel, type ArticlePart, type AutopostConfig } from '@timba/shared';
import { get, post, del, put } from '../lib/api';
import { toast, toastError } from '../store';
import { t } from '../strings';
import NewChannel from './NewChannel';
import '../styles/autopost.css';

const a = t.autopost,
  path = '/api/admin/autopost';
type Source = AutoChannel['sources'][number];
type Preview = { warning?: string; urls: string[]; parts: ArticlePart[]; allowed: boolean };

function ChannelReaderSettings({
  channel,
  save,
}: {
  channel: AutoChannel;
  save: (v: Partial<AutoChannel>) => void;
}) {
  const [limit, setLimit] = useState(channel.articleLimit ?? 300);
  return (
    <div>
      <ArticleSettings value={limit} onChange={setLimit} />
      {limit !== channel.articleLimit && (
        <button className="ap-main" onClick={() => save({ articleLimit: limit })}>
          {a.save}
        </button>
      )}
    </div>
  );
}

export default function AdminAutopost() {
  const [channels, set] = useState<AutoChannel[]>([]);
  const [create, setCreate] = useState(false);
  const [editor, edit] = useState<{ channel: AutoChannel; source?: Source }>();
  const [busy, wait] = useState(false);
  const reload = () => get<AutoChannel[]>(path + '/').then(set);
  useEffect(() => {
    void reload().catch(toastError);
  }, []);
  async function act(job: () => Promise<unknown>) {
    wait(true);
    try {
      await job();
      edit(undefined);
      await reload();
    } catch (e) {
      toastError(e);
    } finally {
      wait(false);
    }
  }
  if (create)
    return (
      <div className="auto-new">
        <NewChannel
          onDone={(chat) => {
            setCreate(false);
            if (chat)
              void get<AutoChannel[]>(path + '/')
                .then((list) => {
                  set(list);
                  const channel = list.find((c) => c.chat === chat.id);
                  if (channel) edit({ channel });
                })
                .catch(toastError);
          }}
        />
      </div>
    );
  if (editor)
    return (
      <Editor
        {...editor}
        busy={busy}
        back={() => edit(undefined)}
        save={(config) =>
          act(() => post(path + '/sources', { chat: editor.channel.chat, id: editor.source?.id, config }))
        }
      />
    );
  return (
    <fieldset className="autopost" disabled={busy}>
      <div className="ap-row">
        <button className="ap-main" onClick={() => setCreate(true)}>
          ＋ {a.create}
        </button>
        <button onClick={() => act(reload)}>{busy ? a.busy : a.refresh}</button>
      </div>
      {!channels.length && <p>{a.empty}</p>}
      {channels.map((c) => {
        const save = (value: Partial<AutoChannel>) =>
          act(() => put(path + '/channels/' + c.chat, { ...c, ...value, sources: undefined }));
        return (
          <section key={c.chat}>
            <div className="ap-row">
              <strong>{c.title}</strong>
              <small>
                {a.sources} · {c.sources.length}
              </small>
              <button onClick={() => save({ enabled: !c.enabled })}>{c.enabled ? a.pause : a.resume}</button>
            </div>
            <ChannelReaderSettings key={c.articleLimit} channel={c} save={save} />
            <details>
              <summary>
                {a.settings} · {c.start_hour}–{c.end_hour} UTC
              </summary>
              <form
                key={JSON.stringify([c.start_hour, c.end_hour, c.silent])}
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  void save({
                    start_hour: Number(f.get('start')),
                    end_hour: Number(f.get('end')),
                    silent: f.has('silent'),
                  });
                }}
              >
                <small>{a.schedule}</small>
                <div className="ap-grid">
                  <label>
                    {a.start}
                    <input required type="number" min={0} max={23} name="start" defaultValue={c.start_hour} />
                  </label>
                  <label>
                    {a.end}
                    <input required type="number" min={1} max={24} name="end" defaultValue={c.end_hour} />
                  </label>
                </div>
                <label>
                  <input type="checkbox" name="silent" defaultChecked={c.silent} /> {a.silent}
                </label>
                <button>{a.save}</button>
              </form>
            </details>
            {c.sources.map((s) => {
              const run = (history = 0) =>
                act(async () =>
                  toast((await post<{ result: string }>(path + '/run', { id: s.id, history })).result),
                );
              return (
                <article key={s.id}>
                  <b>{s.config.name || new URL(s.config.url).hostname}</b> · {a.count} {s.count}
                  <small>{s.config.url}</small>
                  <details>
                    <summary>
                      {s.logs.length
                        ? new Date(s.logs[0].stamp).toLocaleString() + ' · ' + s.logs[0].result
                        : a.waiting}
                    </summary>
                    {a.logs}
                    {s.logs.map((l, i) => (
                      <small key={i}>
                        {new Date(l.stamp).toLocaleString()} · {l.result}
                      </small>
                    ))}
                  </details>
                  <div className="ap-row">
                    <button disabled={!c.enabled || !s.config.enabled} onClick={() => run()}>
                      {a.launch}
                    </button>
                    <select
                      aria-label={a.history}
                      disabled={!c.enabled || !s.config.enabled}
                      value=""
                      onChange={(e) => run(+e.target.value)}
                    >
                      <option disabled value="">
                        {a.history}
                      </option>
                      {[1, 5, 10].map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                    <button onClick={() => edit({ channel: c, source: s })}>{a.edit}</button>
                    <button
                      onClick={() =>
                        act(() =>
                          post(path + '/sources', {
                            chat: c.chat,
                            id: s.id,
                            config: { ...s.config, enabled: !s.config.enabled },
                          }),
                        )
                      }
                    >
                      {s.config.enabled ? a.pause : a.resume}
                    </button>
                    <button
                      className="ap-danger"
                      onClick={() => confirm(a.confirm) && act(() => del(path + '/sources/' + s.id))}
                    >
                      {a.removeSource}
                    </button>
                  </div>
                </article>
              );
            })}
            <button className="ap-main" onClick={() => edit({ channel: c })}>
              ＋ {a.add}
            </button>
          </section>
        );
      })}
    </fieldset>
  );
}

function Editor({
  channel,
  source,
  busy,
  back,
  save,
}: {
  channel: AutoChannel;
  source?: Source;
  busy: boolean;
  back: () => void;
  save: (c: AutopostConfig) => void;
}) {
  const [c, set] = useState(
    () => source?.config ?? { ...autopostSchema.parse({ url: 'https://example.org' }), url: '' },
  );
  const [preview, show] = useState<Preview>();
  const [loading, wait] = useState(false);
  const change = (patch: Partial<AutopostConfig>) => {
    set({ ...c, ...patch });
    show(undefined);
  };
  function field(k: Exclude<keyof AutopostConfig, 'images' | 'enabled' | 'author'>) {
    const num = typeof c[k] === 'number';
    return (
      <label key={k}>
        {a[k]}
        <input
          type={num ? 'number' : k === 'url' ? 'url' : 'text'}
          required={num || k === 'url'}
          min={num ? 1 : undefined}
          max={k === 'limit' ? 50 : 1440}
          value={c[k]}
          onChange={(e) => change({ [k]: num ? Number(e.target.value) : e.target.value })}
        />
      </label>
    );
  }
  async function check() {
    wait(true);
    show(undefined);
    try {
      show(await post<Preview>(path + '/preview', c));
    } catch (e) {
      toastError(e);
    } finally {
      wait(false);
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(c);
      }}
    >
      <fieldset className="autopost" disabled={busy || loading}>
        <div className="ap-row">
          <button type="button" onClick={back}>
            ← {a.cancel}
          </button>
          <strong>{channel.title}</strong>
        </div>
        <section>
          <small>{a.info}</small>
          {field('url')}
          <div className="ap-grid">
            {field('name')}
            <label>
              {a.mode}
              <select value={c.mode} onChange={(e) => change({ mode: e.target.value as AutopostConfig['mode'] })}>
                {(['auto', 'rss', 'html'] as const).map((m) => (
                  <option key={m} value={m}>
                    {a[m]}
                  </option>
                ))}
              </select>
            </label>
            {field('minutes')}
            {field('limit')}
            {field('include')}
            {field('exclude')}
          </div>
          {(['enabled', 'images', 'author'] as const).map((k) => (
            <label key={k}>
              <input type="checkbox" checked={c[k]} onChange={(e) => change({ [k]: e.target.checked })} /> {a[k]}
            </label>
          ))}
          <details>
            <summary>{a.advanced}</summary>
            <div className="ap-grid">
              {(['card', 'link', 'title', 'body', 'image', 'byline', 'date', 'remove'] as const).map(field)}
            </div>
          </details>
          <div className="ap-row">
            <button type="button" disabled={!c.url} onClick={check}>
              {loading ? a.busy : a.preview}
            </button>
            <button className="ap-main">{a.save}</button>
          </div>
        </section>
        {preview && (
          <section>
            <b>{a.found}</b>
            {preview.urls.map((u) => (
              <small key={u}>{u}</small>
            ))}
            <b>{a.example}</b>
            {preview.warning && <p role="status">{preview.warning}</p>}
            {!preview.allowed && <p>{a.filtered}</p>}
            {preview.parts.map((p, i) => (
              <article key={i}>
                {p.images.map((img, j) =>
                  img ? <img key={j} src={img} alt={a.photo} /> : <small key={j}>{a.photo}</small>,
                )}
                <div style={{ whiteSpace: 'pre-wrap' }}>{p.text}</div>
              </article>
            ))}
          </section>
        )}
      </fieldset>
    </form>
  );
}
