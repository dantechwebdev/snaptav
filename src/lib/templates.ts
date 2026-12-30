import type { Block, Span, TemplateId, TextNode } from '../types';
import { uid } from './api';

export type PageTemplate = {
  id: Exclude<TemplateId, 'blank'>;
  name: string;
  category: string;
  description: string;
  icon: string;
  /** Seeded publication title — the renderer header prints this, so blocks must not repeat it. */
  title: string;
  subtitle: string;
  blocks: () => Block[];
};

type BlockDraft = Omit<Block, 'position'>;
const textBlock = (nodes: TextNode[]): BlockDraft => ({ id: uid(), type: 'text', content: { nodes } });
const imageBlock = (layout: 'grid' | 'carousel' | 'stack' = 'grid'): BlockDraft => ({
  id: uid(), type: 'image', content: { layout, images: [] },
});
/** Single centred portrait; renderer shows no download/ZIP chrome for this role. */
const profileBlock = (): BlockDraft => ({
  id: uid(), type: 'image', content: { layout: 'stack', role: 'profile', images: [] },
});
const withPositions = (drafts: BlockDraft[]): Block[] =>
  drafts.map((d, position) => ({ ...d, position }));

const h = (text: string, level: 1 | 2 | 3 = 2): TextNode => ({ kind: 'heading', level, spans: [{ text }] });
const p = (...spans: (string | Span)[]): TextNode => ({
  kind: 'paragraph',
  spans: spans.map((s) => (typeof s === 'string' ? { text: s } : s)),
});
const list = (...items: string[]): TextNode => ({
  kind: 'list', ordered: false, items: items.map((text) => [{ text }]),
});
const link = (text: string, href: string): Span => ({ text, href });

const contactLine = (): TextNode =>
  p(
    link('email@example.com', 'mailto:email@example.com'),
    '  ·  ',
    link('+234 000 000 0000', 'tel:+2340000000000'),
    '  ·  City, Country  ·  ',
    link('your-portfolio.example.com', 'https://your-portfolio.example.com'),
  );

export const PAGE_TEMPLATES: PageTemplate[] = [
  {
    id: 'cv-professional',
    name: 'Professional CV',
    category: 'Career',
    description: 'A clear, recruiter-friendly CV with profile photo, contact links, skills, experience and education — each section its own editable block.',
    icon: '📄',
    title: 'Your Full Name',
    subtitle: 'Professional title · City, Country',
    blocks: () => withPositions([
      profileBlock(),
      textBlock([contactLine()]),
      textBlock([
        h('Professional Profile'),
        p('Write a concise 3–5 sentence summary of your experience, strengths and the value you bring. Replace this sample text with your own story.'),
      ]),
      textBlock([
        h('Core Skills'),
        list('Skill or area of expertise', 'Skill or area of expertise', 'Skill or area of expertise', 'Tools, technologies or methods'),
      ]),
      textBlock([
        h('Work Experience'),
        h('Job Title · Company Name', 3),
        p('Month Year – Present · City'),
        list(
          'Describe a meaningful responsibility or achievement. Use action verbs and measurable results where possible.',
          'Add a second accomplishment that shows impact, ownership or growth.',
        ),
        h('Previous Job Title · Company Name', 3),
        p('Month Year – Month Year · City'),
        list('Summarise the work you did and the outcome it produced.'),
      ]),
      textBlock([
        h('Education'),
        h('Qualification · Institution', 3),
        p('Year completed · Relevant coursework, honours or project (optional)'),
      ]),
      textBlock([
        h('Certifications & Professional Development'),
        list('Certification or course · Issuing organisation · Year', 'Certification or course · Issuing organisation · Year'),
      ]),
      textBlock([h('References'), p('Available upon request.')]),
    ]),
  },
  {
    id: 'cv-modern',
    name: 'Modern Profile',
    category: 'Career',
    description: 'A shorter, bolder personal profile with a strong introduction and compact sections.',
    icon: '🪪',
    title: 'Your Name',
    subtitle: 'Your role or professional headline',
    blocks: () => withPositions([
      profileBlock(),
      textBlock([contactLine()]),
      textBlock([
        h('About Me'),
        p('Introduce yourself in a few confident sentences. Focus on your speciality, experience and the kind of problems you solve.'),
      ]),
      textBlock([
        h('What I Bring'),
        list('Expertise or strength one', 'Expertise or strength two', 'Expertise or strength three'),
      ]),
      textBlock([
        h('Selected Experience'),
        h('Role · Organisation', 3),
        p('Dates'),
        p('A brief description of your contribution, strongest achievement and measurable impact.'),
      ]),
      textBlock([
        h('Education & Credentials'),
        p('Qualification, institution and year. Add certifications or relevant training below.'),
      ]),
      textBlock([
        h('Let’s Connect'),
        p(
          link('email@example.com', 'mailto:email@example.com'),
          '  ·  ',
          link('+234 000 000 0000', 'tel:+2340000000000'),
          '  ·  ',
          link('your-portfolio.example.com', 'https://your-portfolio.example.com'),
        ),
      ]),
    ]),
  },
  {
    id: 'article',
    name: 'Editorial Article',
    category: 'Writing',
    description: 'A serif headline, introduction, structured article and closing note.',
    icon: '✍️',
    title: 'Your Article Headline',
    subtitle: 'A short deck that draws readers into the story.',
    blocks: () => withPositions([
      textBlock([
        p('A compelling one-sentence introduction. Tell readers why this story matters.'),
        h('The Opening'),
        p('Start with the most interesting idea, observation or moment. Give the reader a reason to continue.'),
      ]),
      imageBlock('stack'),
      textBlock([
        h('The Main Story'),
        p('Develop your argument or narrative here. Keep paragraphs focused and use headings to guide the reader.'),
      ]),
      textBlock([
        h('A Key Point'),
        { kind: 'quote', spans: [{ text: 'Add a memorable quote, insight or takeaway.' }] },
      ]),
      textBlock([
        h('More Detail'),
        p('Add evidence, examples, context or another part of the story.'),
      ]),
      textBlock([
        h('The Conclusion'),
        p('Bring the story together and leave readers with a clear thought or action.'),
      ]),
    ]),
  },
  {
    id: 'project-showcase',
    name: 'Project Showcase',
    category: 'Portfolio',
    description: 'Present a project with a hero visual, context, process and results.',
    icon: '🚀',
    title: 'Project Name',
    subtitle: 'A quick description of what you built and why it matters.',
    blocks: () => withPositions([
      imageBlock('stack'),
      textBlock([
        h('Project Overview'),
        p('What is the project? Who is it for? What problem does it solve?'),
      ]),
      textBlock([
        h('The Challenge'),
        p('Explain the need, limitation or opportunity that inspired this work.'),
      ]),
      textBlock([
        h('My Approach'),
        list('Research, planning or discovery', 'Design and implementation choices', 'Tools, technologies or collaborators'),
      ]),
      imageBlock('grid'),
      textBlock([
        h('The Outcome'),
        p('Describe the result. Add numbers, user feedback or concrete improvements when available.'),
      ]),
      textBlock([
        h('What I Learned'),
        p('Share one useful insight or next step.'),
      ]),
      textBlock([
        h('Explore Further'),
        p(link('your-project.example.com', 'https://your-project.example.com'), '  ·  Add a demo link or contact information.'),
      ]),
    ]),
  },
  {
    id: 'event-invitation',
    name: 'Event Invitation',
    category: 'Personal',
    description: 'A centred announcement with the details, a warm message and media.',
    icon: '🎉',
    title: 'You’re Invited!',
    subtitle: 'A special day, a shared moment, an invitation to join us.',
    blocks: () => withPositions([
      imageBlock('stack'),
      textBlock([
        h('The Details'),
        list('Date: Add the date', 'Time: Add the time', 'Venue: Add the location', 'RSVP: Add a contact or link'),
      ]),
      textBlock([
        h('A Note to Guests'),
        p('Write a warm message explaining what the occasion means and why you would love them to be there.'),
      ]),
      textBlock([
        h('Looking Forward to Seeing You'),
        p('Add the host name and any final information guests need.'),
      ]),
    ]),
  },
];
