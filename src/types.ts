export interface User { id: string; email: string; name?: string | null }

export type Lifespan = '1h' | '24h' | '3d' | '7d' | '30d' | 'permanent';
export type BlockType = 'text' | 'image' | 'audio' | 'video';
export const TEMPLATE_IDS = ['blank', 'cv-professional', 'cv-modern', 'article', 'project-showcase', 'event-invitation'] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];
export type Align = 'left' | 'center' | 'right';

export interface Span {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  href?: string;
}

export type TextNode =
  | { kind: 'heading'; level: 1 | 2 | 3; align?: Align; spans: Span[] }
  | { kind: 'paragraph'; align?: Align; spans: Span[] }
  | { kind: 'quote'; align?: Align; spans: Span[] }
  | { kind: 'list'; ordered: boolean; items: Span[][] };

export interface TextContent { nodes: TextNode[] }

export interface ImageItem {
  assetId: string;
  derivativeAssetId?: string;
  caption?: string;
  description?: string;
  filename?: string;
  viewUrl?: string;
  downloadUrl?: string;
}
export interface ImageContent {
  layout: 'grid' | 'carousel' | 'stack';
  /** 'profile' renders a single centred portrait without download chrome (CV templates). */
  role?: 'profile';
  images: ImageItem[];
}

export interface AudioContent {
  assetId?: string;
  coverAssetId?: string;
  title?: string;
  description?: string;
  filename?: string;
  viewUrl?: string;
  downloadUrl?: string;
  coverUrl?: string;
}

export interface VideoContent {
  assetId?: string;
  posterAssetId?: string;
  title?: string;
  description?: string;
  filename?: string;
  viewUrl?: string;
  downloadUrl?: string;
  posterUrl?: string;
}

export type BlockContent = TextContent | ImageContent | AudioContent | VideoContent;

export interface Block {
  id: string;
  type: BlockType;
  position: number;
  content: BlockContent;
}

export interface Publication {
  templateId?: TemplateId | null;
  id: string;
  title: string;
  description?: string | null;
  status: string; // draft | published | revoked | expired (server-defined)
  publicId?: string | null;
  lifespan?: Lifespan | null;
  expiresAt?: string | null;
  publishedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
  blocks?: Block[];
}

export interface PublicPublication {
  templateId?: TemplateId | null;
  title: string;
  description?: string | null;
  publishedAt?: string | null;
  expiresAt?: string | null;
  publicId: string;
}
