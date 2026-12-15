import { useState } from 'react';

/** A compact command resets every card even when the URL already says compact. */
export function useNewsView(onChange: (expanded: boolean) => unknown) {
  const [resetGroups, setResetGroups] = useState(0);
  const changeExpanded = (expanded: boolean) => {
    if (!expanded) setResetGroups(value => value + 1);
    void onChange(expanded);
  };
  return { resetGroups, changeExpanded };
}