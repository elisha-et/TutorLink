// Attendance and the student's private review progress are separate.
export function reviewState(outcome,role){
  if(role!=="student"||outcome?.status!=="completed")return null;
  if(outcome.stars!=null)return "Reviewed";
  return outcome.can_rate?"Review ready":null;
}

export function outcomeLabel(outcome,role){
  return reviewState(outcome,role)??{
    completed:"Completed",missed:"Missed",awaiting:"Awaiting confirmation",disputed:"Needs resolution"
  }[outcome?.status];
}
