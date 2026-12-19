// Existing frontend URLs mapped to WordPress Place IDs.
export const migratedPartners: Record<string, number> = {
  "cambridge": 5987,
  "the-answer-series": 5509,
  "conquesta-academic-annual-school-olympiads": 4114,
  "bellavista-share": 5349,
  "praxis-school-borderless-learning": 4642,
};

export function isMigratedPartner(slug: string): boolean {
  return Object.prototype.hasOwnProperty.call(
    migratedPartners,
    slug
  );
}

export function getDirectorySlug(
  id: number,
  wordpressSlug: string
): string {
  return (
    Object.keys(migratedPartners).find(
      (slug) => migratedPartners[slug] === id
    ) ?? wordpressSlug
  );
}
