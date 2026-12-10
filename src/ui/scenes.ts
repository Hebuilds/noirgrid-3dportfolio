import { ABOUT, CONTACT, LINES, PROJECTS, SITE } from '../content';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const pad2 = (n: number) => String(n).padStart(2, '0');

/** Builds the words of every scene after the hero, from src/content.ts. */
export function renderScenes(root: HTMLElement): void {
  const line = (key: keyof typeof LINES) =>
    `<p class="line" data-line="${key}">${LINES[key]
      .map((row, i) => `<span class="line__row${i ? ' line__row--soft' : ''}"><span class="line__in">${esc(row)}</span></span>`)
      .join('')}</p>`;

  const work = PROJECTS.map(
    (p, i) => `
      <article class="work__item${i === 0 ? ' is-active' : ''}">
        <h2 class="work__title"><span class="clip"><span>${esc(p.title)}</span></span></h2>
        <p class="work__kind"><span class="clip"><span>${esc(p.kind)}</span></span></p>
        <p class="work__meta"><span class="clip"><span>${esc(p.meta)}</span></span></p>
        ${p.url ? `<a class="btn work__link" href="${esc(p.url)}" target="_blank" rel="noopener">View the site</a>` : ''}
      </article>`,
  ).join('');

  const specs = ABOUT.specs.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');

  const action = (label: string, href: string, deep: boolean) =>
    href
      ? `<a class="btn${deep ? ' btn--deep' : ''}" href="${esc(href)}">${label}</a>`
      : `<a class="btn${deep ? ' btn--deep' : ''}" data-pending title="Address to be added">${label}</a>`;

  root.innerHTML = `
    <section class="scene scene--unbuild" aria-label="Unbuild">
      ${line('a')}
      ${line('b')}
    </section>

    <section class="scene scene--work" id="work" aria-label="Selected work">
      <div class="work">
        <p class="work__count"><span data-work-no>01</span><i></i><span>${pad2(PROJECTS.length)}</span></p>
        <div class="work__items">${work}</div>
      </div>
    </section>

    <section class="scene scene--about" id="about" aria-label="About">
      <div class="about">
        <p class="eyebrow rise"><i></i>About</p>
        <h2 class="about__lead rise">${esc(ABOUT.lead)}</h2>
        <dl class="spec rise">${specs}</dl>
        <p class="colophon rise">Website by <a href="https://noirgrid.dev">Noirgrid</a> <span aria-hidden="true">·</span> <a href="/credits/">Credits</a></p>
      </div>
    </section>

    <section class="scene scene--contact" id="contact" aria-label="Contact">
      <div class="contact">
        <h2 class="contact__lead rise">${esc(CONTACT.lead)}</h2>
        <p class="contact__actions rise">
          ${action('Email', CONTACT.email ? `mailto:${CONTACT.email}` : '', true)}
          ${action('WhatsApp', CONTACT.whatsapp ? `https://wa.me/${CONTACT.whatsapp.replace(/\D/g, '')}` : '', false)}
        </p>
      </div>
      <p class="contact__foot rise">© ${new Date().getFullYear()} ${esc(SITE.studio)}<br />${esc(SITE.city)}<br />${esc(SITE.coords)}</p>
    </section>`;
}
