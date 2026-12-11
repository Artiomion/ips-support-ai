import { Markdown, type MarkdownComponents } from "@astryxdesign/core/Markdown";

const components: MarkdownComponents = {
  image: ({ alt }) => alt,
  link: ({ href, children }) => /^https?:\/\//i.test(href)
    ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
    : children,
};

export default function AnswerMarkdown({ children }: { children: string }) {
  return <Markdown density="compact" headingLevelStart={2} className="widget-answer" components={components}>{children}</Markdown>;
}
