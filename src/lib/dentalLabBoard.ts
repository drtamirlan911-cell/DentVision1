export interface DentalLabBoardStage {
  id: string;
  label: string;
}

/**
 * Select the production lanes that contain work for the default "Все" view.
 * The stage filters still include every lifecycle state, so a user can open
 * an empty stage deliberately without rendering a wall of empty columns.
 */
export function getVisibleDentalLabBoardStages<T extends DentalLabBoardStage>(
  stages: readonly T[],
  groupedOrders: Readonly<Record<string, readonly unknown[] | undefined>>,
  selectedStage?: string,
): T[] {
  if (selectedStage) {
    return stages.filter((stage) => stage.id === selectedStage);
  }

  return stages.filter((stage) => (groupedOrders[stage.id]?.length ?? 0) > 0);
}
