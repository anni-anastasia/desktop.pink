import { useEffect, useState } from 'react';
import { Glyph } from './Glyph';
import type { Icon, Post, Site } from './types';

const external = (url: string) => (/^https?:/.test(url) ? { target: '_blank', rel: 'noopener noreferrer' } : {});

export const Html = ({ html }: { html: string }) => (
  // The generator has already removed scripts and unsafe links.
  <div className="prose" dangerouslySetInnerHTML={{ __html: html }} />
);

function PostDate({ date, lang }: { date: string; lang: string }) {
  const text = new Date(`${date}T12:00:00Z`).toLocaleDateString(lang, { day: '2-digit', month: '2-digit', year: 'numeric' });
  return <time dateTime={date}>{text}</time>;
}

const FILE: Icon = { text: '▤' };
const LINK: Icon = { text: '✶' };

export function Projects({ site }: { site: Site }) {
  if (!site.projects.length) return <p className="empty">{site.strings.no_projects}</p>;
  return (
    <ul className="list">
      {site.projects.map((p, i) => (
        <li className="proj" key={i}>
          <Glyph icon={p.icon ?? FILE} />
          <div>
            <div className="name">{p.url ? <a href={p.url} {...external(p.url)}>{p.name}</a> : p.name}</div>
            <div className="desc">{p.description}</div>
            {p.tags.length > 0 && <div className="tags">{p.tags.map((t) => `#${t}`).join(' ')}</div>}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Socials({ site }: { site: Site }) {
  if (!site.socials.length) return <p className="empty">{site.strings.no_links}</p>;
  return (
    <ul className="list">
      {site.socials.map((s, i) => (
        <li key={i}>
          <a className="social-row" href={s.url} {...external(s.url)}>
            <Glyph icon={s.icon ?? LINK} />
            <span className="net">{s.name}</span>
            <span className="handle">{s.label}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function Blog({ site, onOpen }: { site: Site; onOpen: (slug: string) => void }) {
  const { posts, strings, base, lang } = site;
  return (
    <>
      <div className="statusline">
        <span>{posts.length} {posts.length === 1 ? strings.file : strings.files}</span>
        <a href={`${base}/rss.xml`}>RSS</a>
      </div>
      {!posts.length && <p className="empty">{strings.empty_folder}</p>}
      <ul className="list">
        {posts.map((p) => (
          <li key={p.slug}>
            <a
              className="file"
              href={`${base}/blog/${p.slug}`}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                e.preventDefault();
                onOpen(p.slug);
              }}
            >
              <Glyph icon={FILE} />
              <span className="file-main">
                <span className="name">{p.title}</span>
                <span className="desc">{p.description}</span>
              </span>
              <PostDate date={p.date} lang={lang} />
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}

export function PostView({ slug, site, initial }: { slug: string; site: Site; initial?: Post }) {
  const [post, setPost] = useState<Post | null>(initial?.slug === slug ? initial : null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (post) return;
    const ctl = new AbortController();
    fetch(`${site.base}/blog/${slug}/post.json`, { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(setPost)
      .catch(() => { if (!ctl.signal.aborted) setFailed(true); });
    return () => ctl.abort();
  }, [slug, post, site.base]);

  if (failed) return <p className="empty">{site.strings.post_failed}</p>;
  if (!post) return <p className="empty">{site.strings.loading}</p>;
  return (
    <article>
      <h1>{post.title}</h1>
      <p className="meta"><PostDate date={post.date} lang={site.lang} /> {post.tags.map((t) => `#${t}`).join(' ')}</p>
      <Html html={post.html} />
    </article>
  );
}
