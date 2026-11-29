import { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import Cookies from "js-cookie";
import { fetchChats, fetchFriends } from "../../store/slices/ChatSlice";
import { fetchFriendRequests, getUser } from "../../store/slices/UserSlice";
import { AppDispatch, RootState } from "../../store/store";

/**
 * Handles auto-login from the stored auth cookie on app boot and
 * hydrates friends, chats, and pending friend requests once authenticated.
 */
export function useAuthHydration(): void {
  const dispatch = useDispatch<AppDispatch>();
  const isLogin = useSelector((state: RootState) => state.user.isLogin);
  const authtoken = useSelector((state: RootState) => state.user.authtoken);

  useEffect(() => {
    const token = Cookies.get("authtoken");
    if (token) {
      dispatch(getUser({ authtoken: token }));
    }
  }, [dispatch]);

  useEffect(() => {
    if (isLogin && authtoken) {
      dispatch(fetchFriends({ authtoken }));
      dispatch(fetchChats({ authtoken }));
      dispatch(fetchFriendRequests({ authtoken }));
    }
  }, [isLogin, authtoken, dispatch]);
}
