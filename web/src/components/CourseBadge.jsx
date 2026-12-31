import {BadgeCheck} from "lucide-react";

const meaning="Transcript checked: B or higher in this course, based on a self-uploaded transcript";

export function CourseBadge(){
  return <span className="course-verified" role="img" aria-label={meaning} title={meaning}>
    <BadgeCheck size={17} aria-hidden="true" strokeWidth={2.4}/>
  </span>;
}

export function BadgeLegend(){
  return <small className="badge-legend"><BadgeCheck size={17} aria-hidden="true"/>
    <span>{meaning}. Howard University hasn’t authenticated the document or endorsed the tutor.</span>
  </small>;
}
