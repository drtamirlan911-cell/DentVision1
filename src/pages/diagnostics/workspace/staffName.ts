export interface StaffDisplayNameParts {
  firstName: string;
  lastName: string;
}

/** Split a display name on any whitespace while keeping compound surnames intact. */
export function splitStaffDisplayName(value: unknown): StaffDisplayNameParts {
  const parts = String(value ?? '').trim().split(/\s+/).filter(Boolean);
  return {
    firstName: parts[0] ?? '',
    lastName: parts.slice(1).join(' '),
  };
}
