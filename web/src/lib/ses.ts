// ONB-05: colours of the TÜİK socio-economic layer (district level, shown, not scored)
export const SES_LEVELS = ['upper_a', 'lower_upper_b', 'middle_c', 'lower_d', 'lowest_e'] as const;
export const SES_LEVEL_COLORS = ['#3B1F5C', '#6A4C93', '#9C86C2', '#C9BCE0', '#ECE6F5'];   // A (highest) → E (lowest)
// district fill by TÜİK SES 2023 score, light (low) to dark (high); the Ankara range is about 97…178
export const SES_BREAKS = [110, 125, 140, 155, 170];
export const SES_RAMP = ['#F2EEF8', '#DCD2EC', '#BFAEDC', '#9C86C2', '#6A4C93', '#3B1F5C'];
