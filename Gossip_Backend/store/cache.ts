import { LRUCache } from "lru-cache";
import type { UserSettings } from "@gossip/shared";

export interface CachedUser {
  uid: string;
  username: string;
  firstname: string;
  lastname: string;
  email: string;
  profile: string;
  settings: UserSettings;
}

export interface CacheSchema {
  user: CachedUser;
  friends: ReadonlySet<string>;
}

type CacheKey = keyof CacheSchema;

class GossipCache {
  private cache = new LRUCache<string, object>({
    max: 5000,
    ttl: 1000 * 60 * 10, // 10 minutes
  });

  set<K extends CacheKey>(type: K, id: string, value: CacheSchema[K]): void {
    this.cache.set(`${type}:${id}`, value);
  }

  get<K extends CacheKey>(type: K, id: string): CacheSchema[K] | undefined {
    return this.cache.get(`${type}:${id}`) as CacheSchema[K] | undefined;
  }

  delete<K extends CacheKey>(type: K, id: string): void {
    this.cache.delete(`${type}:${id}`);
  }

  clear(): void {
    this.cache.clear();
  }
}

export const gossipCache = new GossipCache();
