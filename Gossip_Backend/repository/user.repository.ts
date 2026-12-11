import type { SummarizationFormat, UserSettings } from "@gossip/shared";
import { prisma } from "../config/database.js";
import type { UserSettingsModel } from "../generated/prisma/models.js";
import { UserNotFoundError } from "../errors/index.js";

function toSharedUserSettings(
  settings: UserSettingsModel | null | undefined,
): UserSettings {
  return {
    translation: {
      language: settings?.translationLanguage ?? "original",
      alwaysTranslate: settings?.alwaysTranslate ?? false,
    },
    summarization: {
      format: (settings?.summarizationFormat ?? "paragraph") as SummarizationFormat,
    },
  };
}

export async function findUserByUid(uid: string) {
  const user = await prisma.user.findUnique({
    where: { uid },
    include: { settings: true },
  });
  if (!user) throw new UserNotFoundError();
  return {
    ...user,
    settings: toSharedUserSettings(user.settings),
  };
}

export async function findUserSettingsByUid(uid: string): Promise<UserSettings> {
  const settings = await prisma.userSettings.findUnique({
    where: { userUid: uid },
  });
  if (!settings) throw new UserNotFoundError();
  return toSharedUserSettings(settings);
}

export async function findUserByEmail(email: string) {
  const user = await prisma.user.findUnique({
    where: { email },
    include: { settings: true },
  });
  if (!user) return null;
  return {
    ...user,
    settings: toSharedUserSettings(user.settings),
  };
}

export async function emailExists(email: string): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { uid: true },
  });
  return Boolean(user);
}

export async function findUsersByUids(uids: string[]) {
  if (uids.length === 0) return [];
  return await prisma.user.findMany({
    where: { uid: { in: uids } },
    select: { uid: true, profile: true, username: true },
  });
}

export interface CreateUserInput {
  uid: string;
  username: string;
  firstname?: string;
  lastname?: string;
  email: string;
  profile?: string;
  password: string;
  settings?: Partial<UserSettings>;
}

export async function createUser(userData: CreateUserInput) {
  const user = await prisma.user.create({
    data: {
      uid: userData.uid,
      username: userData.username,
      firstname: userData.firstname ?? "",
      lastname: userData.lastname ?? "",
      email: userData.email,
      profile: userData.profile ?? "",
      password: userData.password,
      settings: {
        create: {
          translationLanguage:
            userData.settings?.translation?.language ?? "original",
          alwaysTranslate:
            userData.settings?.translation?.alwaysTranslate ?? false,
          summarizationFormat:
            userData.settings?.summarization?.format ?? "paragraph",
        },
      },
    },
    include: { settings: true },
  });
  return {
    ...user,
    settings: toSharedUserSettings(user.settings),
  };
}

export async function searchUsers(query: string, excludeUid?: string) {
  const trimmed = query.trim();
  if (!trimmed) return [];

  return await prisma.user.findMany({
    where: {
      ...(excludeUid ? { uid: { not: excludeUid } } : {}),
      OR: [
        { uid: { contains: trimmed, mode: "insensitive" } },
        { username: { contains: trimmed, mode: "insensitive" } },
        { firstname: { contains: trimmed, mode: "insensitive" } },
        { lastname: { contains: trimmed, mode: "insensitive" } },
      ],
    },
    select: { uid: true, username: true, profile: true },
    take: 5,
  });
}

export async function updateTranslationLanguage(
  uid: string,
  language: string,
): Promise<UserSettings> {
  const updated = await prisma.userSettings.update({
    where: { userUid: uid },
    data: { translationLanguage: language },
  });
  return toSharedUserSettings(updated);
}

export async function updateAlwaysTranslate(
  uid: string,
  alwaysTranslate: boolean,
): Promise<UserSettings> {
  const updated = await prisma.userSettings.update({
    where: { userUid: uid },
    data: { alwaysTranslate },
  });
  return toSharedUserSettings(updated);
}

export async function updateSummarizationFormat(
  uid: string,
  format: SummarizationFormat,
): Promise<UserSettings> {
  const updated = await prisma.userSettings.update({
    where: { userUid: uid },
    data: { summarizationFormat: format },
  });
  return toSharedUserSettings(updated);
}
