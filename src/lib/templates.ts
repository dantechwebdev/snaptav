import type { Block, TextNode } from '../types';
import { uid } from './api';

export type PageTemplate = {
  id: string;
  name: string;
  category: string;
  description: string;
  icon: string;
  title: string;
  subtitle: string;
  blocks: () => Block[];
};

const textBlock = (nodes: TextNode[], position: number): Block => ({
  id: uid(), type: 'text', position, content: { nodes },
});
const imageBlock = (position: number): Block => ({
  id: uid(), type: 'image', position, content: { layout: 'grid', images: [] },
});
const h = (text: string, level: 1 | 2 | 3 = 2): TextNode => ({ kind: 'heading', level, spans: [{ text }] });
const p = (text: string): TextNode => ({ kind: 'paragraph', spans: [{ text }] });
const list = (...items: string[]): TextNode => ({ kind: 'list', ordered: false, items: items.map((text) => [{ text }]) });

export const PAGE_TEMPLATES: PageTemplate[] = [
  {
    id: 'cv-professional',
    name: 'Professional CV',
    category: 'Career',
    description: 'A clear, recruiter-friendly CV with profile, skills, experience and education sections.',
    icon: '📄',
    title: 'Curriculum Vitae',
    subtitle: 'A professional profile ready to customise and share.',
    blocks: () => [
      imageBlock(0),
      textBlock([
        h('YOUR FULL NAME', 1),
        p('Professional title · City, Country · email@example.com · +234 000 000 0000'),
        h('Professional Profile'),
        p('Write a concise 3–5 sentence summary of your experience, strengths and the value you bring. Replace this sample text with your own story.'),
        h('Core Skills'),
        list('Skill or area of expertise', 'Skill or area of expertise', 'Skill or area of expertise', 'Tools, technologies or methods'),
        h('Work Experience'),
        h('Job Title · Company Name', 3),
        p('Month Year – Present · City'),
        list('Describe a meaningful responsibility or achievement. Use action verbs and measurable results where possible.', 'Add a second accomplishment that shows impact, ownership or growth.'),
        h('Previous Job Title · Company Name', 3),
        p('Month Year – Month Year · City'),
        list('Summarise the work you did and the outcome it produced.'),
        h('Education'),
        h('Qualification · Institution', 3),
        p('Year completed · Relevant coursework, honours or project (optional)'),
        h('Certifications & Professional Development'),
        list('Certification or course · Issuing organisation · Year', 'Certification or course · Issuing organisation · Year'),
        h('References'),
        p('Available upon request.'),
      ], 1),
    ],
  },
  {
    id: 'cv-modern',
    name: 'Modern Profile',
    category: 'Career',
    description: 'A shorter personal profile with a strong introduction and compact sections.',
    icon: '🪪',
    title: 'My Professional Profile',
    subtitle: 'A modern, concise profile for opportunities and introductions.',
    blocks: () => [
      imageBlock(0),
      textBlock([
        h('YOUR NAME', 1),
        p('Your role or professional headline'),
        p('Email · Phone · Location · Portfolio or LinkedIn'),
        h('About Me'),
        p('Introduce yourself in a few confident sentences. Focus on your speciality, experience and the kind of problems you solve.'),
        h('What I Bring'),
        list('Expertise or strength one', 'Expertise or strength two', 'Expertise or strength three'),
        h('Selected Experience'),
        h('Role · Organisation', 3),
        p('Dates'),
        p('A brief description of your contribution, strongest achievement and measurable impact.'),
        h('Education & Credentials'),
        p('Qualification, institution and year. Add certifications or relevant training below.'),
        h('Let’s Connect'),
        p('Email address · Phone number · Website or social profile'),
      ], 1),
    ],
  },
  {
    id: 'article',
    name: 'Editorial Article',
    category: 'Writing',
    description: 'A headline, introduction, structured article and closing note.',
    icon: '✍️',
    title: 'Your Article Headline',
    subtitle: 'A short deck that draws readers into the story.',
    blocks: () => [
      textBlock([
        h('Your Article Headline', 1),
        p('A compelling one-sentence introduction. Tell readers why this story matters.'),
        h('The Opening'),
        p('Start with the most interesting idea, observation or moment. Give the reader a reason to continue.'),
        h('The Main Story'),
        p('Develop your argument or narrative here. Keep paragraphs focused and use headings to guide the reader.'),
        h('A Key Point'),
        { kind: 'quote', spans: [{ text: 'Add a memorable quote, insight or takeaway.' }] },
        h('More Detail'),
        p('Add evidence, examples, context or another part of the story.'),
        h('The Conclusion'),
        p('Bring the story together and leave readers with a clear thought or action.'),
      ], 0),
      imageBlock(1),
    ],
  },
  {
    id: 'project-showcase',
    name: 'Project Showcase',
    category: 'Portfolio',
    description: 'Present a project with visuals, context, process and results.',
    icon: '🚀',
    title: 'Project Name',
    subtitle: 'A quick description of what you built and why it matters.',
    blocks: () => [
      imageBlock(0),
      textBlock([
        h('Project Overview', 1),
        p('What is the project? Who is it for? What problem does it solve?'),
        h('The Challenge'),
        p('Explain the need, limitation or opportunity that inspired this work.'),
        h('My Approach'),
        list('Research, planning or discovery', 'Design and implementation choices', 'Tools, technologies or collaborators'),
        h('The Outcome'),
        p('Describe the result. Add numbers, user feedback or concrete improvements when available.'),
        h('What I Learned'),
        p('Share one useful insight or next step.'),
        h('Explore Further'),
        p('Add a project URL, demo link or contact information.'),
      ], 1),
    ],
  },
  {
    id: 'event-invitation',
    name: 'Event Invitation',
    category: 'Personal',
    description: 'A simple announcement with the details, message and media.',
    icon: '🎉',
    title: 'You’re Invited!',
    subtitle: 'A special day, a shared moment, an invitation to join us.',
    blocks: () => [
      imageBlock(0),
      textBlock([
        h('You’re Invited', 1),
        p('Event name or occasion'),
        h('The Details'),
        list('Date: Add the date', 'Time: Add the time', 'Venue: Add the location', 'RSVP: Add a contact or link'),
        h('A Note to Guests'),
        p('Write a warm message explaining what the occasion means and why you would love them to be there.'),
        h('Looking Forward to Seeing You'),
        p('Add the host name and any final information guests need.'),
      ], 1),
    ],
  },
];
