import {useEffect, useId, useMemo, useRef, useState} from "react";
import {clean, useCatalog} from "../useCatalog";

function suggestions(rows, value, excluded) {
  const q = clean(value);
  const compact = q.replaceAll(" ", "");
  const parts = compact.match(/^([a-z]{3,5})(\d{1,3})$/);
  const exact = parts && parts[1].toUpperCase() + " " + parts[2].padStart(3, "0");
  const ranked = [];
  for (const row of rows) {
    if (excluded.includes(row.code)) continue;
    const id = row.code.toLowerCase().replace(" ", "");
    let rank;
    if (!q) {
      rank = ["MATH 156","MATH 157","CHEM 003","CHEM 141","PHYS 013","CSCI 135","BIOL 101","ECON 001"].indexOf(row.code);
      if (rank === -1) continue;
    } else if (row.code === exact) rank = 0;
    else if (row.terms.includes(q)) rank = 1;
    else if (id.startsWith(compact) || row.code.endsWith(q)) rank = 2;
    else if (row.terms.some(t => t.startsWith(q))) rank = 3;
    else if (q.split(" ").every(word => row.terms.some(t => t.includes(word)) || id.includes(word))) rank = 4;
    else continue;
    ranked.push({row,rank});
  }
  return ranked.sort((a,b) => a.rank-b.rank).slice(0,10).map(item => item.row);
}

export function CourseBox({value, onChange, onPick, label="Howard course", excluded=[], disabled, home=false, adding=false}) {
  const {courses,failed,retry} = useCatalog();
  const [open,setOpen] = useState(false);
  const [active,setActive] = useState(-1);
  const list = useId();
  const input = useRef(null);
  const options = useMemo(() => suggestions(courses,value,excluded),[courses,value,excluded]);
  const visible = open && !disabled;
  const current = visible && options[active] ? list+"-"+active : undefined;
  useEffect(() => {
    if (current) document.getElementById(current)?.scrollIntoView({block:"nearest"});
  },[current]);
  function select(row) {
    setOpen(false);
    setActive(-1);
    onPick(row.code);
  }
  function key(event) {
    if (event.nativeEvent.isComposing) return;
    if (["ArrowDown","ArrowUp"].includes(event.key)) {
      event.preventDefault();
      setOpen(true);
      const n = options.length;
      if (n) setActive(event.key === "ArrowDown" ? (active+1)%n : (active<=0 ? n-1 : active-1));
    } else if (event.key === "Escape") {
      setOpen(false);
      setActive(-1);
    } else if (event.key === "Enter" && (current || adding)) {
      event.preventDefault();
      if (current) select(options[active]);
      else setOpen(true);
    } else if (event.key === "Enter") setOpen(false);
  }
  return <div className="course-box" onBlur={e => {
    if (!e.currentTarget.contains(e.relatedTarget)) {setOpen(false); setActive(-1);}
  }}>
    <input ref={input} className={home ? "subject-search-input" : "input"}
      role="combobox" aria-label={label} aria-autocomplete="list" autoComplete="off"
      aria-expanded={visible} aria-controls={visible ? list : undefined} aria-activedescendant={current}
      placeholder="Try MATH 156, calc or orgo" value={value} disabled={disabled}
      onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onKeyDown={key}
      onChange={e => {onChange(e.target.value); setOpen(true); setActive(-1);}} />
    {visible && <div className="course-menu">
      <div role="listbox" aria-label="Course suggestions" id={list}>
        {options.map(({code,title},i) => <div key={code} id={list+"-"+i} role="option"
          aria-selected={active === i} onMouseDown={e => e.preventDefault()} onClick={() => select(options[i])}>
          <strong>{code}</strong> {title}
        </div>)}
      </div>
      {!options.length && <div role="status">
        {failed ? <>Catalog unavailable. <button type="button" onClick={() => {input.current?.focus(); retry();}}>Retry</button></> :
          !courses.length ? "Loading Howard courses…" : "No suggestions. Try a different code or title."}
      </div>}
    </div>}
  </div>;
}

export function CourseList({tutor}) {
  if (!tutor.courses?.length)
    return <p>{tutor.legacy?.length ? "Earlier listing · " + tutor.legacy.join(", ") : "No courses listed"}</p>;
  return <ul className="course-list">{tutor.courses.map(c =>
    <li key={c.code}><strong>{c.code}</strong> {c.title}
      {c.verified && <span className="course-verified">
        {import.meta.env.VITE_REVIEW_MODE === "true" ? "Demo verified" : "Verified"}
      </span>}
    </li>)}</ul>;
}
