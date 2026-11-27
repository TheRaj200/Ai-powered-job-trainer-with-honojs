import type { RoadmapIntake, RoadmapPlan, RoadmapState } from '@interview-trainer/contracts';
import { AppError } from '../../lib/errors.js';
export function validatePlan(
  plan: RoadmapPlan,
  intake: RoadmapIntake,
  materials: RoadmapState['materials'],
) {
  const dates = new Map<string, number>();
  const sources = new Set(materials.filter((m) => m.text).map((m) => m.id));
  let previous = '';
  for (const week of plan.weeks) {
    if (
      week.startDate < intake.startDate ||
      week.endDate > intake.endDate ||
      week.endDate < week.startDate ||
      week.startDate <= previous ||
      Date.parse(week.endDate) - Date.parse(week.startDate) > 6 * 86400000
    )
      throw new AppError(
        'INVALID_PLAN',
        'Milestone dates overlap or fall outside the planning window.',
        400,
      );
    previous = week.endDate;
    for (const task of week.tasks) {
      if (task.scheduledDate < week.startDate || task.scheduledDate > week.endDate)
        throw new AppError(
          'INVALID_PLAN',
          'Each task must be scheduled inside its milestone.',
          400,
        );
      if (
        task.sourceIds.some((id) => !sources.has(id)) ||
        (task.origin === 'material' && !task.sourceIds.length) ||
        (task.origin === 'ai' && !intake.allowAdditions)
      )
        throw new AppError(
          'INVALID_PLAN',
          'Task sources or AI additions do not match your settings.',
          400,
        );
      const minutes = (dates.get(task.scheduledDate) ?? 0) + task.estimatedMinutes;
      const weekday = (new Date(task.scheduledDate + 'T12:00:00Z').getUTCDay() + 6) % 7;
      if (minutes > intake.minutesByDay[weekday]!)
        throw new AppError(
          'WORKLOAD_EXCEEDED',
          `Tasks on ${task.scheduledDate} exceed your available minutes. Reduce work or adjust availability.`,
          400,
        );
      dates.set(task.scheduledDate, minutes);
    }
  }
}
