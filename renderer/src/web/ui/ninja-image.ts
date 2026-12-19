const CDN = 'https://web.poecdn.com';

// poe.ninja now sends full image links; older answers sent a path on the GGG CDN.
export const ninjaImage = (image: string): string => (!image ? '' : /^https?:\/\//.test(image) ? image : CDN + image);
