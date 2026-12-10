export type EditableAnswer = { id: string; choices: string[] };
export type QuestionLink = { id: string; options: { id: string }[]; parent?: [string, string] };

// Keep unrelated preferences, including skipped questions. Only descendants
// of a branch the person has just deselected need to be answered again.
export function revisePreferences(answers: EditableAnswer[], questionId: string, choices: string[], questions: QuestionLink[]): EditableAnswer[] {
  const byId = new Map(questions.map(question => [question.id, question]));
  const edited = byId.get(questionId);
  if (!edited || !answers.some(answer => answer.id === questionId)) return answers;
  const selected = [...new Set(choices)].filter(id => edited.options.some(option => option.id === id));
  return answers.flatMap(answer => {
    if (answer.id === questionId) return [{ id: questionId, choices: selected }];
    let question = byId.get(answer.id);
    const visited = new Set<string>();
    while (question?.parent && !visited.has(question.id)) {
      visited.add(question.id);
      const [parent, branch] = question.parent;
      if (parent === questionId && !selected.includes(branch)) return [];
      question = byId.get(parent);
    }
    return [answer];
  });
}
