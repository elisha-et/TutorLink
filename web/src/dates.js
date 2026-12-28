export const zone="America/New_York";
const easternDay=new Intl.DateTimeFormat("sv-SE",{timeZone:zone});
export function dateKey(value=new Date()){
  return easternDay.format(new Date(value));
}
export function addDay(key,n){
  const d=new Date(key+"T12:00:00Z");
  d.setUTCDate(d.getUTCDate()+n);
  return d.toISOString().slice(0,10);
}
export function dayName(key,options={weekday:"long",month:"long",day:"numeric"}){
  return new Date(key+"T12:00:00Z").toLocaleDateString("en-US",{timeZone:zone,...options});
}
export function timeName(iso){
  return new Date(iso).toLocaleTimeString("en-US",{timeZone:zone,hour:"numeric",minute:"2-digit"});
}
export function clock(minute){
  if(minute===1440)return "Midnight";
  const hour=Math.floor(minute/60);
  return (hour%12||12)+(minute%60?":30":":00")+(hour>=12?" PM":" AM");
}
export const steps=Array.from({length:48},(_,i)=>i*30);
export function sessionTime({start,minutes}){
  return dayName(dateKey(start),{weekday:"short",month:"short",day:"numeric",year:"numeric"})+
    " · "+timeName(start)+" – "+timeName(Date.parse(start)+minutes*60000)+" ET";
}
export function problem(e){
  const message=e.response?.data?.detail;
  return typeof message==="string"?message:"Couldn’t save this change. Refresh and try again.";
}
