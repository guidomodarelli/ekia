/**
 * `Markdown`: a text Claude writes in Markdown (the detail of an idea), read as titles, lists, emphasis, code, quotes,
 * separators, links and GFM tables, with Reloop's type and ReUI's tokens.
 *
 * It goes inside something that already has its title (a row of a list), so its headings start a level under it: the
 * top-most heading the text uses becomes an `<h3>`, the next an `<h4>`… and they stay small (sans, semibold), not the
 * display font of the page titles.
 *
 * Safe by construction, on `react-markdown` (no raw HTML plugin): HTML in the text shows as text, a link is a link only
 * with `http`, `https` or `mailto` and opens in another tab without handing it this page, and an image shows its
 * alternative text instead of loading anything. Long words and URLs wrap; a wide table scrolls on its own.
 */
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "cn";

/** The link targets a text may open. Anything else (`javascript:`, `data:`, a path of Reloop) stays plain text. */
const SAFE_LINK = /^(?:https?:\/\/|mailto:)/i;
/** The heading tags by rank: the top-most heading of the text is an `<h3>` (the row around it has the `<h2>`). */
const HEADING_TAGS = ["h3", "h4", "h5", "h6"] as const;
/** Size by rank inside the text: the top one a little over the body, the rest at its size. */
const HEADING_CLASSES = [
  "mt-5 mb-1.5 text-[16.5px] leading-snug font-semibold text-foreground first:mt-0",
  "mt-4 mb-1 text-[15.5px] leading-snug font-semibold text-foreground first:mt-0",
  "mt-3 mb-1 text-[15px] leading-snug font-semibold text-foreground/85 first:mt-0",
  "mt-3 mb-1 text-[15px] leading-snug font-medium text-muted-foreground first:mt-0",
] as const;

/** The piece of a Markdown tree this file reads: a node, its children and, on a heading, its depth. */
type MarkdownNode = { type: string; depth?: number; children?: MarkdownNode[] };

function headingsOf(node: MarkdownNode): MarkdownNode[] {
  return (node.children ?? []).flatMap((child) => (child.type === "heading" ? [child] : headingsOf(child)));
}

/**
 * Remark step that moves every heading up so the top-most one the text uses is depth 1 (Claude often starts with `##`).
 *
 * @returns the transform over the tree.
 */
function remarkHeadingsFromTop() {
  return (tree: MarkdownNode) => {
    const headings = headingsOf(tree);
    const top = Math.min(...headings.map((found) => found.depth ?? 1));
    for (const found of headings) found.depth = (found.depth ?? 1) - top + 1;
  };
}

/**
 * The address a link keeps: the same when it is safe, nothing otherwise (the `a` below then renders plain text).
 *
 * @param url the address as written.
 * @returns it, or an empty string.
 */
function safeUrl(url: string): string {
  return SAFE_LINK.test(url.trim()) ? url.trim() : "";
}

/**
 * The heading of a rank inside the text (0 for the top-most), with its tag and size.
 *
 * @param rank the depth of the Markdown heading minus one, after `remarkHeadingsFromTop`.
 * @returns the component react-markdown renders it with.
 */
function headingAtRank(rank: number): NonNullable<Components["h1"]> {
  const Tag = HEADING_TAGS[Math.min(rank, HEADING_TAGS.length - 1)] ?? "h6";
  const className = HEADING_CLASSES[Math.min(rank, HEADING_CLASSES.length - 1)];
  return function MarkdownHeading({ node: _node, ...props }) {
    return <Tag {...props} className={className} />;
  };
}

const COMPONENTS: Components = {
  h1: headingAtRank(0),
  h2: headingAtRank(1),
  h3: headingAtRank(2),
  h4: headingAtRank(3),
  h5: headingAtRank(3),
  h6: headingAtRank(3),
  p: ({ node: _node, ...props }) => <p {...props} className="my-2 first:mt-0 last:mb-0" />,
  ul: ({ node: _node, ...props }) => (
    <ul {...props} className="my-2 list-disc space-y-1 pl-5 marker:text-muted-foreground [li_&]:my-1" />
  ),
  ol: ({ node: _node, ...props }) => (
    <ol {...props} className="my-2 list-decimal space-y-1 pl-5 marker:text-muted-foreground [li_&]:my-1" />
  ),
  li: ({ node: _node, ...props }) => <li {...props} className="pl-0.5" />,
  strong: ({ node: _node, ...props }) => <strong {...props} className="font-semibold text-foreground" />,
  a: ({ node: _node, href, children }) =>
    href ? (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-primary underline underline-offset-2 hover:no-underline"
      >
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  img: ({ alt }) => (alt ? <span className="text-muted-foreground italic">{alt}</span> : null),
  blockquote: ({ node: _node, ...props }) => (
    <blockquote {...props} className="my-3 border-l-2 border-border pl-3 text-muted-foreground" />
  ),
  hr: () => <hr className="my-4 border-border" />,
  code: ({ node: _node, className, ...props }) => (
    <code
      {...props}
      className={cn("rounded-sm bg-muted px-1 py-px font-mono text-[0.88em] text-foreground", className)}
    />
  ),
  pre: ({ node: _node, ...props }) => (
    <pre
      {...props}
      className="my-3 overflow-x-auto rounded-md bg-muted/60 px-3 py-2.5 font-mono text-[13px] leading-[1.55] [overflow-wrap:normal] whitespace-pre [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-[1em]"
    />
  ),
  table: ({ node: _node, ...props }) => (
    <div className="my-3 max-w-full overflow-x-auto">
      <table {...props} className="w-max min-w-full border-collapse text-[14px] [overflow-wrap:normal]" />
    </div>
  ),
  th: ({ node: _node, ...props }) => (
    <th {...props} className="border-b border-border px-3 py-1.5 text-left align-bottom font-semibold first:pl-0" />
  ),
  td: ({ node: _node, ...props }) => (
    <td {...props} className="border-b border-border/60 px-3 py-1.5 align-top first:pl-0" />
  ),
};

const REMARK_PLUGINS = [remarkGfm, remarkHeadingsFromTop];

/**
 * The text, read as Markdown.
 *
 * @param props `children`, the Markdown text; `className`, the size and color of its running text and where it goes.
 * @returns the rendered text, in a `div`.
 */
export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cn("min-w-0 [overflow-wrap:anywhere]", className)}>
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={COMPONENTS} urlTransform={safeUrl}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
