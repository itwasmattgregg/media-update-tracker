export type IngestedEvent = {
  eventType: string;
  title: string;
  summary?: string | null;
  eventDate?: Date | null;
  sourceEntityId?: string | null;
  sourceUrl?: string | null;
  rawKey?: string | null;
  canonicalKeyParts?: Record<string, string | number | boolean | null | undefined>;
};

