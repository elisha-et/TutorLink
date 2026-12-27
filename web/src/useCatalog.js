import {useEffect, useState} from "react";
import {api} from "./api";

let cached;
function load() {
  if (!cached) {
    cached = api.get("/courses", {timeout: 65000}).then(({data}) => {
      if (!Array.isArray(data) || !data.length) throw Error();
      return data.map(row => ({
        ...row, id: row.code.toLowerCase().replace(" ", ""),
        terms: [row.title, ...row.aliases].map(clean),
      })).sort((a,b) => a.code.localeCompare(b.code,"en") || a.title.localeCompare(b.title,"en"));
    }).catch(error => { cached = undefined; throw error; });
  }
  return cached;
}

export function clean(text) {
  return text.toLowerCase().replace(/([a-z])(\d)/g, "$1 $2").replace(/[\s._-]+/g, " ").trim();
}

export function useCatalog() {
  const [courses, setCourses] = useState([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    load().then(data => { if (live) setCourses(data); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [attempt]);
  return {courses, failed, retry: () => { setFailed(false); setAttempt(n => n + 1); }};
}
