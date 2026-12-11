import { authSocket } from "../middlewares/authSocket.middleware.js";
import {
  updateAlwaysTranslate,
  updateSummarizationFormat,
  updateTranslationLanguage,
} from "../repository/user.repository.js";
import type { UserStore } from "../store/sessionStore.js";
import type {
  ClientHandler,
  TypedServer,
  TypedSocket,
} from "../types/socket.types.js";
import { ClientToServerEvents, socketSuccess } from "@gossip/shared";
import { onSocketEvent } from "../utils/on-socket-event.js";

export default function registerSettingsHandlers(
  _io: TypedServer,
  socket: TypedSocket,
  usersStore: UserStore,
): void {
  const changeLanguage: ClientHandler<
    ClientToServerEvents.ChangeLanguage
  > = async ({ language }, ack) => {
    const uid = socket.data.uid;

    const updatedSettings = await updateTranslationLanguage(uid, language);

    socket.data.log.info("Translation Language Changed");
    usersStore.updateTranslationSettings(uid, updatedSettings.translation);
    ack(socketSuccess({ language }));
  };

  const changeAlwaysTranslate: ClientHandler<
    ClientToServerEvents.ChangeAlwaysTranslate
  > = async ({ alwaysTranslate }, ack) => {
    const uid = socket.data.uid;

    const updatedSettings = await updateAlwaysTranslate(uid, alwaysTranslate);

    socket.data.log.info("Always Translation Settings Changed");
    usersStore.updateTranslationSettings(uid, updatedSettings.translation);
    ack(socketSuccess({ alwaysTranslate }));
  };

  const changeSummarizationFormat: ClientHandler<
    ClientToServerEvents.ChangeSummarizationFormat
  > = async ({ format }, ack) => {
    const uid = socket.data.uid;

    const updatedSettings = await updateSummarizationFormat(uid, format);

    socket.data.log.info("Summarization Settings Changed");
    usersStore.updateSummarizationSettings(uid, updatedSettings.summarization);
    ack(socketSuccess({ format }));
  };

  onSocketEvent(socket, ClientToServerEvents.ChangeLanguage, changeLanguage);
  onSocketEvent(
    socket,
    ClientToServerEvents.ChangeAlwaysTranslate,
    changeAlwaysTranslate,
  );
  onSocketEvent(
    socket,
    ClientToServerEvents.ChangeSummarizationFormat,
    changeSummarizationFormat,
  );
}
