"use client";
// A small, safe Markdown preview for legal drafts: headings, paragraphs,
// lists, blockquotes, bold, italic, code and https links. It builds React
// nodes rather than HTML strings, so a draft can't inject markup into the
// panel, and it's a preview rather than a second renderer to keep in sync
// with the app — the app owns how owners finally read this.
import type { ReactNode } from "react";

function inline(text: string, key = ""): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|_[^_]+_)/g;
  let last = 0; let m: RegExpExecArray | null; let i = 0;
  while ((m = pattern.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const token = m[0];
    const k = `${key}-${i++}`;
    if (token.startsWith("**")) out.push(<strong key={k}>{inline(token.slice(2, -2), k)}</strong>);
    else if (token.startsWith("`")) out.push(<code key={k}>{token.slice(1, -1)}</code>);
    else if (token.startsWith("[")) {
      const [, label, href] = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token) ?? [];
      out.push(href?.startsWith("https://")
        ? <a key={k} href={href} target="_blank" rel="noreferrer" style={{ fontWeight: 700, color: "#B85E08" }}>{label}</a>
        : <span key={k}>{label} <span className="muted">({href})</span></span>);
    } else out.push(<em key={k}>{inline(token.slice(1, -1), k)}</em>);
    last = m.index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ source }: { source: string }) {
  const blocks: ReactNode[] = [];
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  let i = 0; let key = 0;
  const isBlockStart = (l: string) =>
    /^(#{1,4}\s|>\s?|[-*]\s|\d+[.)]\s|---+\s*$|\|)/.test(l);

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const Tag = (["h2", "h3", "h4", "h4"] as const)[level - 1];
      blocks.push(<Tag key={key++} className={`md-h md-h${level}`}>{inline(heading[2], `h${key}`)}</Tag>);
      i++; continue;
    }
    if (/^---+\s*$/.test(line)) { blocks.push(<hr key={key++} className="md-hr" />); i++; continue; }
    if (/^>\s?/.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) quoted.push(lines[i++].replace(/^>\s?/, ""));
      blocks.push(<blockquote key={key++} className="md-quote">
        <Markdown source={quoted.join("\n")} />
      </blockquote>);
      continue;
    }
    if (/^\s*[-*]\s+/.test(line) || /^\s*\d+[.)]\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && lines[i].trim()) {
        const item = /^\s*(?:[-*]|\d+[.)])\s+(.*)$/.exec(lines[i]);
        if (item) items.push(item[1]);
        else if (items.length && /^\s+\S/.test(lines[i])) items[items.length - 1] += " " + lines[i].trim();
        else break;
        i++;
      }
      const List = ordered ? "ol" : "ul";
      blocks.push(<List key={key++} className="md-list">
        {items.map((item, j) => <li key={j}>{inline(item, `li${key}-${j}`)}</li>)}
      </List>);
      continue;
    }
    if (line.trim().startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const cells = lines[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      blocks.push(<div key={key++} className="table-wrap"><table>
        <tbody>{rows.map((r, j) => <tr key={j}>
          {r.map((c, k) => j === 0
            ? <th key={k}>{inline(c, `t${key}-${j}-${k}`)}</th>
            : <td key={k}>{inline(c, `t${key}-${j}-${k}`)}</td>)}
        </tr>)}</tbody>
      </table></div>);
      continue;
    }
    const para = [line.trim()];
    i++;
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) para.push(lines[i++].trim());
    blocks.push(<p key={key++} className="md-p">{inline(para.join(" "), `p${key}`)}</p>);
  }
  return <div className="md">{blocks}</div>;
}
