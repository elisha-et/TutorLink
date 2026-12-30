import {Rating} from "./Rating";
import {useCallback, useId, useLayoutEffect, useMemo, useRef, useState} from "react";
import {defaultRangeExtractor, useVirtualizer} from "@tanstack/react-virtual";
import {clean, useCatalog} from "../useCatalog";

const EMPTY = [];

function suggestions(rows, value) {
  const q = clean(value);
  if (!q) return rows;
  const words = q.split(" ");
  const compact = words.join("");
  const parts = compact.match(/^([a-z]{3,5})(\d{1,3})$/);
  const exact = parts && parts[1].toUpperCase() + " " + parts[2].padStart(3, "0");
  // Keep catalog order within each rank. No result limit, even for a single letter.
  const groups = [[], [], [], [], []];
  for (const row of rows) {
    if (row.code === exact) groups[0].push(row);
    else if (row.terms.includes(q)) groups[1].push(row);
    else if (row.id.startsWith(compact) || row.code.endsWith(q)) groups[2].push(row);
    else if (row.terms.some(t => t.startsWith(q))) groups[3].push(row);
    else if (words.every(word => row.id.includes(word) || row.terms.some(t => t.includes(word)))) {
      groups[4].push(row);
    }
  }
  return groups.flat();
}

function CourseMenu({list, options, active, selected, select, failed, retry, loading}) {
  const viewport = useRef(null);
  const count = options.length;
  // Keep the bottom options reachable when a tall hero places the field low on screen.
  useLayoutEffect(() => {
    const menu = viewport.current.parentElement;
    const observer = new ResizeObserver(() => {
      if (menu.getBoundingClientRect().bottom > window.innerHeight) {
        menu.scrollIntoView({block:"nearest"});
      }
    });
    observer.observe(menu);
    return () => observer.disconnect();
  }, []);
  // Keep aria-activedescendant mounted even when the user scrolls past it.
  const rangeExtractor = useCallback(range => {
    const indices = defaultRangeExtractor(range);
    if (active >= 0 && active < range.count && !indices.includes(active)) {
      indices.push(active);
      indices.sort((a,b) => a-b);
    }
    return indices;
  }, [active]);
  const rows = useVirtualizer({
    count, getScrollElement: () => viewport.current,
    estimateSize: () => 54, overscan: 6, rangeExtractor,
    getItemKey: useCallback(i => options[i].code, [options]),
  });
  useLayoutEffect(() => {
    if (active >= 0 && active < count) rows.scrollToIndex(active, {align:"auto"});
  }, [active, count, rows]);

  return <div className="course-menu">
    <div role="status" aria-live="polite">
      {failed ? <>Catalog unavailable. <button type="button" onClick={retry}>Retry</button></> :
        loading ? "Loading Howard courses…" :
        count ? count.toLocaleString("en-US") + (count === 1 ? " course" : " courses") :
        "No matching courses. Try a different code or title."}
    </div>
    <div ref={viewport} role="listbox" aria-label="Course suggestions" id={list}
      aria-busy={loading} onMouseDown={e => e.preventDefault()}>
      <div role="presentation" style={{height:rows.getTotalSize(), position:"relative"}}>
        {rows.getVirtualItems().map(item => {
          const {code,title} = options[item.index];
          const alreadyListed = selected.includes(code);
          return <div key={code} data-index={item.index} ref={rows.measureElement}
            style={{transform:"translateY("+item.start+"px)"}}
            role="option" id={list+"-"+item.index} aria-posinset={item.index+1}
            aria-setsize={count} aria-selected={active===item.index} aria-disabled={alreadyListed}
            onClick={() => { if (!alreadyListed) select(code); }}>
            <strong>{code}</strong> {title}{alreadyListed && " · Already listed"}
          </div>;
        })}
      </div>
    </div>
  </div>;
}

export function CourseBox({value, onChange, onPick, label="Howard course", selected=EMPTY, disabled, home=false, adding=false}) {
  const {courses,failed,retry} = useCatalog();
  const [open,setOpen] = useState(false);
  const [active,setActive] = useState(-1);
  const list = useId();
  const input = useRef(null);
  const options = useMemo(() => suggestions(courses,value),[courses,value]);
  const visible = open && !disabled;
  const current = visible && options[active] ? list+"-"+active : undefined;
  function close() {
    setOpen(false);
    setActive(-1);
  }
  function select(code) {
    close();
    onPick(code);
  }
  function key(event) {
    if (event.nativeEvent.isComposing) return;
    const {key} = event;
    const edge = visible && (key === "Home" || key === "End") && (!value || active >= 0);
    if (key === "ArrowDown" || key === "ArrowUp" || edge) {
      event.preventDefault();
      setOpen(true);
      const n = options.length;
      const step = key === "ArrowUp" || key === "End" ? -1 : 1;
      let next = edge || active < 0 ? (step > 0 ? 0 : n-1) : (active+step+n)%n;
      for (let i=0; i<n; i++) {
        if (!selected.includes(options[next].code)) {
          setActive(next);
          return;
        }
        next = (next+step+n)%n;
      }
      setActive(-1);
    } else if (key === "Escape") {
      close();
    } else if (key === "Enter" && (current || adding)) {
      event.preventDefault();
      if (current && !selected.includes(options[active].code)) select(options[active].code);
      else setOpen(true);
    } else if (key === "Enter") close();
  }
  return <div className="course-box" onBlur={e => {
    if (!e.currentTarget.contains(e.relatedTarget)) close();
  }}>
    <input ref={input} className={home ? "subject-search-input" : "input"}
      role="combobox" aria-label={label} aria-autocomplete="list" autoComplete="off"
      aria-expanded={visible} aria-controls={visible ? list : undefined} aria-activedescendant={current}
      placeholder={home?"Search by course name or code":"Try MATH 156, calc or orgo"} value={value} disabled={disabled}
      onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onKeyDown={key}
      onChange={e => {onChange(e.target.value); setOpen(true); setActive(-1);}} />
    {visible && <CourseMenu key={value} list={list} options={options} active={active}
      selected={selected} select={select} failed={failed} loading={!failed && !courses.length}
      retry={() => {input.current?.focus(); retry();}}/>}
  </div>;
}

export function CatalogSource() {
  return <small className="catalog-source">
    <a href="https://ous.howard.edu/media/2301" target="_blank" rel="noopener noreferrer">
      Howard University 2025–26 Undergraduate Catalog</a> (2,549 courses)
  </small>;
}

export function CourseList({tutor,showRatings=false}) {
  if (!tutor.courses?.length)
    return <p>{tutor.legacy?.length ? "Earlier listing · " + tutor.legacy.join(", ") : "No courses listed"}</p>;
  return <><ul className="course-list">{tutor.courses.map(c =>
    <li key={c.code}><strong>{c.code}</strong> {c.title}
      {showRatings&&<Rating stats={c.rating}/>}
      {c.verified && <span className="course-verified">
        {import.meta.env.VITE_REVIEW_MODE === "true" ? "Demo · transcript checked" : "Transcript checked"}
      </span>}
    </li>)}</ul>
    {tutor.courses.some(c=>c.verified)&&<small>A checked course matched a B or higher on a self-uploaded record. Howard University hasn’t authenticated the file or endorsed the tutor.</small>}</>;
}
