/**
 * Curated list of RSS feeds for the Daily Medical Journal Digest.
 * All are public / free-to-ingest. Edit this file to add/remove sources.
 *
 * If you want a custom PubMed feed (e.g., filtered by keyword), go to
 *   https://www.ncbi.nlm.nih.gov/myncbi/  →  create a saved search  →  "Create RSS"
 * then paste that URL here in place of the default PubMed entry below.
 */
export type FeedSource = {
  id: string;
  source: string;
  url: string;
  defaultTags?: string[];
};

export const FEEDS: FeedSource[] = [
  {
    id: "nejm",
    source: "NEJM",
    url: "https://www.nejm.org/action/showFeed?jc=nejm&type=etoc&feed=rss",
    defaultTags: ["General Medicine"],
  },
  {
    id: "lancet",
    source: "The Lancet",
    url: "https://www.thelancet.com/rssfeed/lancet_current.xml",
    defaultTags: ["General Medicine"],
  },
  {
    id: "jama",
    source: "JAMA",
    url: "https://jamanetwork.com/rss/site_3/67.xml",
    defaultTags: ["General Medicine"],
  },
  {
    id: "sciencedaily-med",
    source: "ScienceDaily",
    url: "https://www.sciencedaily.com/rss/health_medicine.xml",
    defaultTags: ["Health News"],
  },
  {
    id: "medlineplus",
    source: "MedlinePlus",
    url: "https://medlineplus.gov/feeds/news_en.xml",
    defaultTags: ["Health News"],
  },
];
