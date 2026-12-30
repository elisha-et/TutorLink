import {Star} from "lucide-react";

export function Rating({stats,label,overall=false}){
  if(!stats)return null;
  return <span className="rating">
    {label&&<strong>{label}</strong>}
    {stats.count?<><Star fill="currentColor" aria-hidden="true"/>
      <span>{stats.average.toFixed(1)}/5 · {stats.count} {stats.count===1?"review":"reviews"}</span></>:
      <span>No reviews yet</span>}
    {overall&&stats.completed>0&&<span>· {stats.completed} completed {stats.completed===1?"session":"sessions"}</span>}
  </span>;
}

export function TutorRating({tutor}){
  if(tutor.ratings_unavailable)return <small>Ratings unavailable</small>;
  return <Rating stats={tutor.rating} overall label="Overall"/>;
}
