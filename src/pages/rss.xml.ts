import rss from '@astrojs/rss';
import { getCollection } from 'astro:content';
import type { APIContext } from 'astro';
import { person } from '~/config/site';

export async function GET(context: APIContext) {
  const items = (await getCollection('articles', (a) => !a.data.draft)).sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
  return rss({
    title: `${person.nameFa} (${person.brand})`,
    description: person.headline,
    site: context.site!,
    items: items.map((a) => ({ title: a.data.title, description: a.data.description, pubDate: a.data.date, link: `/articles/${a.id}/`, categories: a.data.tags })),
    customData: '<language>fa</language>',
  });
}
