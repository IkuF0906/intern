export const isCandidateTask = (task) => (
  task?.sent === true
  || task?.tag === "candidate_request"
  || task?.tag === "候補者への依頼"
)

export const isStaffTask = (task) => !isCandidateTask(task)
