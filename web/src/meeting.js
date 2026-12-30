// Same stored column as before. Never render untrusted protocols or lookalike hosts.
export function meetingUrl(input) {
  if(typeof input!=="string" || input.length>2048 || /[\s\\]/.test(input) || !/^https:\/\//i.test(input))return null;
  try {
    const link=new URL(input);
    if(link.username||link.password||link.port)return null;
    if(link.hostname==="meet.google.com" &&
      /^\/(?:[a-z]{3}-[a-z]{4}-[a-z]{3}|lookup\/[a-z0-9_-]+)\/?$/i.test(link.pathname))return link.href;
    if(/^(?:[a-z0-9-]+\.)*zoom\.(us|com)$/.test(link.hostname)&&
      /^\/(?:[jw]\/\d{9,11}|my\/[a-z0-9._-]+|wc\/(?:join\/\d{9,11}|\d{9,11}\/join))\/?$/i.test(link.pathname))return link.href;
  } catch { return null; }
  return null;
}
