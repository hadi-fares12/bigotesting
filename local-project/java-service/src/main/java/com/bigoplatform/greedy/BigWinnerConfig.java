package com.bigoplatform.greedy;

import java.util.*;

/**
 * Big Winner (Greedy Game) configuration derived from the official Android APK and H5 source.
 */
public final class BigWinnerConfig {
    public static final int ACTIVITY_ID = 10001;
    public static final String GAME_NAME = "Big Winner";
    public static final String H5_ENTRY_URL = "https://activity.bigo.tv/live/act/greedy_game/index.html";

    public record GameTarget(int id, String name, int multiplier, double theoreticalProb) {
        public Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("id", id);
            map.put("name", name);
            map.put("multiplier", multiplier);
            map.put("theoreticalProb", theoreticalProb);
            return map;
        }
    }

    public static final List<GameTarget> TARGETS = List.of(
        new GameTarget(1, "Orange", 5, 0.19),
        new GameTarget(2, "Bell", 5, 0.19),
        new GameTarget(3, "Watermelon", 5, 0.19),
        new GameTarget(4, "Star", 5, 0.19),
        new GameTarget(5, "Apple", 10, 0.095),
        new GameTarget(6, "Bar", 15, 0.063),
        new GameTarget(7, "Crown", 25, 0.038),
        new GameTarget(8, "777", 45, 0.021)
    );

    public static GameTarget getTarget(int id) {
        for (GameTarget t : TARGETS) {
            if (t.id() == id) return t;
        }
        return null;
    }

    public static Map<String, Object> getGameMetadata() {
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("activityId", ACTIVITY_ID);
        meta.put("gameName", GAME_NAME);
        meta.put("h5EntryUrl", H5_ENTRY_URL);
        List<Map<String, Object>> targetList = new ArrayList<>();
        for (GameTarget t : TARGETS) {
            targetList.add(t.toMap());
        }
        meta.put("targets", targetList);
        meta.put("targetCount", TARGETS.size());
        meta.put("disclaimer", "Statistical estimates only. Outcome of each round is determined by remote server draw.");
        return meta;
    }
}
