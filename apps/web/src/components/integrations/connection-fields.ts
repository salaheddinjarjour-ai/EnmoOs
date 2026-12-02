import { t } from "@/i18n";
import type { ClientConnectionField } from "@enmo/shared";

/*
 * What the owners see for each per-client id: its name, where to find it and what it looks like.
 * Typed over every field, so a field added to ClientConnections cannot reach a screen unlabelled.
 */

export interface ConnectionFieldInfo {
  label: string;
  /** Where to find the id. */
  hint: string;
  placeholder: string;
}

export const CONNECTION_FIELD_INFO: Readonly<Record<ClientConnectionField, ConnectionFieldInfo>> = {
  metaAdAccountId: {
    label: t("Meta ad account id"),
    hint: t(
      "In Meta Ads Manager, the account ID shown in the account menu. Write it as act_ and the digits.",
    ),
    placeholder: "act_1234567890",
  },
  linkedinOrganizationId: {
    label: t("LinkedIn organization id"),
    hint: t("The number in the address of the company page's admin view."),
    placeholder: "12345678",
  },
  tiktokAdvertiserId: {
    label: t("TikTok advertiser id"),
    hint: t("In TikTok Ads Manager, the advertiser ID shown next to the account name."),
    placeholder: "7012345678901234567",
  },
  whatsappNumber: {
    label: t("WhatsApp number"),
    hint: t("The client's number in international format: + and the country code, no spaces."),
    placeholder: "+971501234567",
  },
  telegramChatId: {
    label: t("Telegram chat id"),
    hint: t(
      "The chat's number (a group's or channel's is negative), or @name for a public channel.",
    ),
    placeholder: "-1001234567890",
  },
  googleDriveFolderId: {
    label: t("Google Drive folder id"),
    hint: t(
      "Open the shared folder in Drive: the id is the last part of its address, after /folders/.",
    ),
    placeholder: "1AbCdEfGhIjKlMnOpQrStUvWxYz012345",
  },
  canvaBrandTemplateId: {
    label: t("Canva brand template id"),
    hint: t(
      "The id of the client's brand template in Canva. Brand templates need a Canva Enterprise plan.",
    ),
    placeholder: "EAFxyz123abc",
  },
  elevenLabsVoiceId: {
    label: t("ElevenLabs voice id"),
    hint: t("In ElevenLabs, the voice's ID in its details in the voice library."),
    placeholder: "21m00Tcm4TlvDq8ikWAM",
  },
};
