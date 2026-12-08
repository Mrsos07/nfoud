import sanitizeHtml from 'sanitize-html';

function toParagraphs(content: string) {
  if (/<(p|h[2-4]|ul|ol|blockquote|figure)[\s>]/i.test(content)) return content;
  return content
    .split(/\r?\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => `<p>${block.replace(/\r?\n/g, '<br>')}</p>`)
    .join('');
}

export function renderArticleHtml(content: string): string {
  try {
    return sanitizeHtml(toParagraphs(content), {
      allowedTags: ['p', 'br', 'strong', 'em', 'b', 'i', 'u', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'a', 'blockquote', 'img', 'figure', 'figcaption'],
      allowedAttributes: {
        a: ['href', 'target', 'rel'],
        img: ['src', 'alt', 'width', 'height', 'class'],
        '*': ['class'],
      },
      transformTags: {
        a: (tagName, attribs) => ({
          tagName,
          attribs: attribs.target === '_blank'
            ? { ...attribs, rel: 'noopener noreferrer' }
            : attribs,
        }),
      },
    });
  } catch (e) {
    console.error('sanitizeHtml failed:', e);
    return toParagraphs(content);
  }
}
