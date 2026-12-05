import type {Metadata} from 'next';

export const SITE_URL='https://sift-app.sift-vova445.workers.dev';
export const SITE_NAME='B4Bill';
export const OG_IMAGE='/og-image.png';
export const OG_IMAGE_ALT='B4Bill допомагає перевірити ціну, автопродовження та повернення перед оплатою.';
export const SEO_CONTENT_UPDATED_AT='2026-11-03T00:00:00.000Z';

export const SITEMAP_ROUTES=[
  {path:'/',changeFrequency:'weekly',priority:1},
  {path:'/legal',changeFrequency:'monthly',priority:0.6},
  {path:'/privacy',changeFrequency:'yearly',priority:0.4},
  {path:'/terms',changeFrequency:'yearly',priority:0.4},
  {path:'/refund',changeFrequency:'yearly',priority:0.4},
  {path:'/account-deletion',changeFrequency:'yearly',priority:0.4},
  {path:'/domains',changeFrequency:'weekly',priority:0.7},
  {path:'/domains/methodology',changeFrequency:'yearly',priority:0.5},
] as const;

export function absoluteSiteUrl(path=''){
  return new URL(path,`${SITE_URL}/`).toString();
}

export const ROBOTS_CONFIG={
  rules:{userAgent:'*',allow:'/',disallow:['/api/','/health']},
  sitemap:absoluteSiteUrl('/sitemap.xml'),
} as const;

export const STRUCTURED_DATA={
  '@context':'https://schema.org',
  '@graph':[
    {
      '@type':'Organization',
      '@id':absoluteSiteUrl('/#organization'),
      name:'AVEIron',
      alternateName:SITE_NAME,
      url:SITE_URL,
      email:'support@sift.app',
      brand:{'@type':'Brand',name:SITE_NAME},
      logo:{
        '@type':'ImageObject',
      url:absoluteSiteUrl('/b4bill-logo.png'),
      contentUrl:absoluteSiteUrl('/b4bill-logo.png'),
        width:1312,
        height:1199,
      },
    },
    {
      '@type':'WebSite',
      '@id':absoluteSiteUrl('/#website'),
      url:SITE_URL,
      name:SITE_NAME,
      alternateName:'B4Bill — know before you pay',
      description:'Перевірте ціну, автопродовження, повернення та умови скасування перед оплатою.',
      inLanguage:'uk-UA',
      publisher:{'@id':absoluteSiteUrl('/#organization')},
    },
  ],
} as const;

export function serializeStructuredData(){
  return JSON.stringify(STRUCTURED_DATA).replace(/</g,'\\u003c');
}

export function pageMetadata(path:string,title:string,description:string):Metadata{
  return{
    title,
    description,
    alternates:{canonical:path},
    openGraph:{
      type:'website',
      locale:'uk_UA',
      siteName:SITE_NAME,
      title,
      description,
      url:path,
      images:[{url:OG_IMAGE,width:1200,height:630,alt:OG_IMAGE_ALT}],
    },
    twitter:{
      card:'summary_large_image',
      title,
      description,
      images:[OG_IMAGE],
    },
  };
}
