import { ROLES_MAP } from '../../shared/roles';
import type { Camp, DeathCause, RoleId, RuleModules } from '../../shared/types';

/**
 * Returns true if the given role belongs to the wolf camp.
 */
export function isWolfRole(role: RoleId): boolean {
  return ROLES_MAP[role].camp === 'wolf';
}

/**
 * Returns the camp ('wolf' | 'good') for the given role.
 */
export function getCamp(role: RoleId): Camp {
  return ROLES_MAP[role].camp;
}

/**
 * Returns true if the given role is a god role (神職).
 */
export function isGodRole(role: RoleId): boolean {
  return ROLES_MAP[role].category === 'god';
}

/**
 * Returns true if the given role is a villager (平民).
 */
export function isVillagerRole(role: RoleId): boolean {
  return ROLES_MAP[role].category === 'villager';
}

/**
 * Determines whether the Hunter can fire their gun given the cause of death and board rules.
 */
export function canHunterShoot(cause: DeathCause, rules: RuleModules): boolean {
  if (cause === 'witch_poison') {
    return false;
  }
  if (cause === 'white_wolf_drag') {
    return !rules.whiteWolfBlocksHunter;
  }
  if (
    cause === 'wolf_kill' ||
    cause === 'exile' ||
    cause === 'same_guard_save' ||
    cause === 'black_wolf_drag' ||
    cause === 'wolf_beauty_link'
  ) {
    return true;
  }
  return false;
}

/**
 * Determines whether the Black Wolf King can drag a player down given the cause of death and rules.
 */
export function canBlackWolfShoot(cause: DeathCause, rules: RuleModules): boolean {
  if (
    cause === 'witch_poison' ||
    cause === 'white_wolf_destruct' ||
    cause === 'white_wolf_drag' ||
    cause === 'knight_duel_win' ||
    cause === 'knight_duel_fail'
  ) {
    return false;
  }
  if (cause === 'exile') {
    return rules.blackWolfKingCanShootOnExile;
  }
  if (cause === 'wolf_kill' || cause === 'same_guard_save') {
    return rules.blackWolfKingCanShootOnNightDeath;
  }
  if (cause === 'hunter_shot' || cause === 'black_wolf_drag' || cause === 'wolf_beauty_link') {
    return true;
  }
  return false;
}

/**
 * Determines whether the Witch can use the antidote on herself on the given night/day.
 */
export function canWitchSelfSave(day: number, rules: RuleModules): boolean {
  switch (rules.witchCanSelfSave) {
    case 'always':
      return true;
    case 'never':
      return false;
    case 'first_night_only':
      return day === 1;
  }
}

/**
 * Determines whether the Guard can protect targetSeat (null represents empty guard).
 */
export function canGuardTarget(
  targetSeat: number | null,
  lastGuardedSeat: number | null,
  rules: RuleModules
): boolean {
  if (targetSeat === null) {
    return true;
  }
  if (!rules.guardConsecutiveSameTarget && lastGuardedSeat !== null && targetSeat === lastGuardedSeat) {
    return false;
  }
  return true;
}

/**
 * Determines whether the Wolf Beauty can charm targetSeat tonight.
 */
export function canWolfBeautyCharm(
  targetSeat: number,
  lastCharmedSeat: number | null,
  selfSeat: number
): boolean {
  if (targetSeat === selfSeat) {
    return false;
  }
  if (lastCharmedSeat !== null && targetSeat === lastCharmedSeat) {
    return false;
  }
  return true;
}
