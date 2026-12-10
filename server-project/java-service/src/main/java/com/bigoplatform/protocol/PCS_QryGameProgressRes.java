package com.bigoplatform.protocol;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Direct Java 21 port of sg.bigo.home.main.room.hot.component.hotword.proto.PCS_QryGameProgressRes
 * and sg.bigo.live.component.bigwinner.protocol.{BigWinner2Anchor, BigWinner2Audience, BigWinner2All, PlayingRoomInfo, BigWinnerPlayerInfo}
 * URI: 500719
 */
public class PCS_QryGameProgressRes {
    public static final int URI = 500719;

    public static class PlayingRoomInfo {
        private long roomId;
        private int anchorUid;
        private String headIcon = "";
        private String nickName = "";
        private Map<String, String> ext = new LinkedHashMap<>();

        public PlayingRoomInfo() {}

        public PlayingRoomInfo(long roomId, int anchorUid, String headIcon, String nickName) {
            this.roomId = roomId;
            this.anchorUid = anchorUid;
            this.headIcon = headIcon != null ? headIcon : "";
            this.nickName = nickName != null ? nickName : "";
        }

        public void marshall(YYBufferWriter writer) {
            writer.writeLong(roomId);
            writer.writeInt(anchorUid);
            writer.writeString(headIcon);
            writer.writeString(nickName);
            writer.writeMapStringString(ext);
        }

        public static PlayingRoomInfo unmarshall(YYBufferReader reader) {
            PlayingRoomInfo info = new PlayingRoomInfo();
            info.roomId = reader.readLong();
            info.anchorUid = reader.readInt();
            info.headIcon = reader.readString();
            info.nickName = reader.readString();
            if (reader.hasRemaining()) {
                info.ext = reader.readMapStringString();
            }
            return info;
        }

        public Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("roomId", String.valueOf(roomId));
            map.put("anchorUid", anchorUid);
            map.put("headIcon", headIcon);
            map.put("nickName", nickName);
            map.put("ext", ext);
            return map;
        }

        public long getRoomId() { return roomId; }
        public int getAnchorUid() { return anchorUid; }
        public String getHeadIcon() { return headIcon; }
        public String getNickName() { return nickName; }
        public Map<String, String> getExt() { return ext; }
    }

    public static class BigWinnerPlayerInfo {
        private int uid;
        private String headIcon = "";
        private String nickName = "";
        private Map<String, String> ext = new LinkedHashMap<>();

        public BigWinnerPlayerInfo() {}

        public BigWinnerPlayerInfo(int uid, String headIcon, String nickName) {
            this.uid = uid;
            this.headIcon = headIcon != null ? headIcon : "";
            this.nickName = nickName != null ? nickName : "";
        }

        public void marshall(YYBufferWriter writer) {
            writer.writeInt(uid);
            writer.writeString(headIcon);
            writer.writeString(nickName);
            writer.writeMapStringString(ext);
        }

        public static BigWinnerPlayerInfo unmarshall(YYBufferReader reader) {
            BigWinnerPlayerInfo info = new BigWinnerPlayerInfo();
            info.uid = reader.readInt();
            info.headIcon = reader.readString();
            info.nickName = reader.readString();
            if (reader.hasRemaining()) {
                info.ext = reader.readMapStringString();
            }
            return info;
        }

        public Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("uid", uid);
            map.put("headIcon", headIcon);
            map.put("nickName", nickName);
            map.put("ext", ext);
            return map;
        }

        public int getUid() { return uid; }
        public String getHeadIcon() { return headIcon; }
        public String getNickName() { return nickName; }
    }

    private int seqId;
    private int resCode;
    private String gameId = "";
    private int gameStatus;
    // BigWinner2Anchor fields
    private List<Integer> entranceFeeRange = new ArrayList<>();
    private List<Integer> playerNumLimitRange = new ArrayList<>();
    private int defaultEntranceFee;
    private int defaultPlayerNumLimit;
    private int defaultIsAutoStart;
    private String historyDividendsWebUrl = "";
    private int anchorDividend;
    private Map<String, String> anchorExt = new LinkedHashMap<>();
    // BigWinner2Audience fields
    private List<PlayingRoomInfo> playingRooms = new ArrayList<>();
    private Map<String, String> audienceExt = new LinkedHashMap<>();
    // BigWinner2All fields
    private String svgaUrl1 = "";
    private String svgaUrl2 = "";
    private int entranceFee;
    private int playerNumLimit;
    private int isAutoStart;
    private List<BigWinnerPlayerInfo> joinedPlayers = new ArrayList<>();
    private int totalPrize;
    private int secondsLeft;
    private int round;
    private List<BigWinnerPlayerInfo> gameResult = new ArrayList<>();
    private int winnerReward;
    private Map<String, String> allExt = new LinkedHashMap<>();

    public PCS_QryGameProgressRes() {}

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(seqId);
        writer.writeInt(resCode);
        writer.writeString(gameId);
        writer.writeInt(gameStatus);
        // BigWinner2Anchor
        writer.writeList(entranceFeeRange, YYBufferWriter::writeInt);
        writer.writeList(playerNumLimitRange, YYBufferWriter::writeInt);
        writer.writeInt(defaultEntranceFee);
        writer.writeInt(defaultPlayerNumLimit);
        writer.writeInt(defaultIsAutoStart);
        writer.writeString(historyDividendsWebUrl);
        writer.writeInt(anchorDividend);
        writer.writeMapStringString(anchorExt);
        // BigWinner2Audience
        writer.writeList(playingRooms, (w, item) -> item.marshall(w));
        writer.writeMapStringString(audienceExt);
        // BigWinner2All
        writer.writeString(svgaUrl1);
        writer.writeString(svgaUrl2);
        writer.writeInt(entranceFee);
        writer.writeInt(playerNumLimit);
        writer.writeInt(isAutoStart);
        writer.writeList(joinedPlayers, (w, item) -> item.marshall(w));
        writer.writeInt(totalPrize);
        writer.writeInt(secondsLeft);
        writer.writeInt(round);
        writer.writeList(gameResult, (w, item) -> item.marshall(w));
        writer.writeInt(winnerReward);
        writer.writeMapStringString(allExt);
        return writer.toByteArray();
    }

    public static PCS_QryGameProgressRes unmarshall(YYBufferReader reader) {
        PCS_QryGameProgressRes res = new PCS_QryGameProgressRes();
        res.seqId = reader.readInt();
        res.resCode = reader.readInt();
        res.gameId = reader.readString();
        res.gameStatus = reader.readInt();
        if (reader.hasRemaining()) {
            try {
                res.entranceFeeRange = reader.readList(YYBufferReader::readInt);
                res.playerNumLimitRange = reader.readList(YYBufferReader::readInt);
                res.defaultEntranceFee = reader.readInt();
                res.defaultPlayerNumLimit = reader.readInt();
                res.defaultIsAutoStart = reader.readInt();
                res.historyDividendsWebUrl = reader.readString();
                res.anchorDividend = reader.readInt();
                res.anchorExt = reader.readMapStringString();

                res.playingRooms = reader.readList(PlayingRoomInfo::unmarshall);
                res.audienceExt = reader.readMapStringString();

                res.svgaUrl1 = reader.readString();
                res.svgaUrl2 = reader.readString();
                res.entranceFee = reader.readInt();
                res.playerNumLimit = reader.readInt();
                res.isAutoStart = reader.readInt();
                res.joinedPlayers = reader.readList(BigWinnerPlayerInfo::unmarshall);
                res.totalPrize = reader.readInt();
                res.secondsLeft = reader.readInt();
                res.round = reader.readInt();
                res.gameResult = reader.readList(BigWinnerPlayerInfo::unmarshall);
                res.winnerReward = reader.readInt();
                res.allExt = reader.readMapStringString();
            } catch (Exception ignored) {
                // Partial unmarshalling tolerated on truncated optional tail
            }
        }
        return res;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("uri", URI);
        map.put("seqId", seqId);
        map.put("resCode", resCode);
        map.put("gameId", gameId);
        map.put("gameStatus", gameStatus);
        map.put("entranceFee", entranceFee);
        map.put("playerNumLimit", playerNumLimit);
        map.put("isAutoStart", isAutoStart);
        map.put("totalPrize", totalPrize);
        map.put("secondsLeft", secondsLeft);
        map.put("round", round);
        map.put("winnerReward", winnerReward);
        map.put("historyDividendsWebUrl", historyDividendsWebUrl);
        List<Map<String, Object>> rooms = new ArrayList<>();
        for (PlayingRoomInfo r : playingRooms) rooms.add(r.toMap());
        map.put("playingRooms", rooms);
        List<Map<String, Object>> players = new ArrayList<>();
        for (BigWinnerPlayerInfo p : joinedPlayers) players.add(p.toMap());
        map.put("joinedPlayers", players);
        List<Map<String, Object>> results = new ArrayList<>();
        for (BigWinnerPlayerInfo p : gameResult) results.add(p.toMap());
        map.put("gameResult", results);
        return map;
    }

    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public int getResCode() { return resCode; }
    public void setResCode(int resCode) { this.resCode = resCode; }
    public String getGameId() { return gameId; }
    public void setGameId(String gameId) { this.gameId = gameId != null ? gameId : ""; }
    public int getGameStatus() { return gameStatus; }
    public void setGameStatus(int gameStatus) { this.gameStatus = gameStatus; }
    public int getEntranceFee() { return entranceFee; }
    public void setEntranceFee(int entranceFee) { this.entranceFee = entranceFee; }
    public int getPlayerNumLimit() { return playerNumLimit; }
    public void setPlayerNumLimit(int playerNumLimit) { this.playerNumLimit = playerNumLimit; }
    public int getTotalPrize() { return totalPrize; }
    public void setTotalPrize(int totalPrize) { this.totalPrize = totalPrize; }
    public int getSecondsLeft() { return secondsLeft; }
    public void setSecondsLeft(int secondsLeft) { this.secondsLeft = secondsLeft; }
    public int getRound() { return round; }
    public void setRound(int round) { this.round = round; }
    public int getWinnerReward() { return winnerReward; }
    public void setWinnerReward(int winnerReward) { this.winnerReward = winnerReward; }
    public List<PlayingRoomInfo> getPlayingRooms() { return playingRooms; }
    public List<BigWinnerPlayerInfo> getJoinedPlayers() { return joinedPlayers; }
    public List<BigWinnerPlayerInfo> getGameResult() { return gameResult; }
    // Convenience aliases used by the internal ingest endpoint
    public void setPlayersNum(int n) { /* derived from joinedPlayers on wire; ignored */ }
    public void setMaxPlayersNum(int n) { this.playerNumLimit = n; }
    public void setLeftTime(int s) { this.secondsLeft = s; }
    public void setAnchorUid(int uid) { /* not part of wire model */ }
    public void setRoundId(String id) {
        try { this.round = Integer.parseInt(id == null ? "" : id.trim()); } catch (NumberFormatException ignored) {}
    }
}
