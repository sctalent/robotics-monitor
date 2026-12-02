// SN42 CADmind: no competition data is published; its public design gallery is the only subnet data.
const CADMIND = 'https://cadmind.ai';

async function readCadmindDetails() {
  const { data } = await upstream(CADMIND + '/api/gallery/preview', 'CADmind');
  const projects = data.projects || [];
  return {
    gallery: [{ type: 'table', title: 'Design gallery', note: 'Public designs on CADmind, newest activity first.', search: true,
      columns: [['name', 'Design', 'text'], ['owner', 'By', 'text'], ['categories', 'Categories', 'text'], ['licence', 'Licence', 'badge'],
        ['rating', 'Rating', 'text'], ['comments', 'Comments', 'number'], ['variants', 'Variants', 'number'], ['created', 'Created', 'date']],
      rows: projects.map(row => ({
        name: row.name, owner: row.owner_display_name || '', categories: (row.categories || []).join(', '), licence: row.licence || '',
        rating: row.rating_count ? row.rating_average?.toFixed(1) + ' (' + row.rating_count + ')' : '', comments: row.comment_count ?? 0,
        variants: row.variants ?? 0, created: Number.isFinite(row.created_ms) ? new Date(row.created_ms).toISOString() : null,
      })) }],
  };
}
