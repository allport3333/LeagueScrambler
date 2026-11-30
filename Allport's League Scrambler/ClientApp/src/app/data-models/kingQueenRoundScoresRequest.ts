import { KingQueenRoundScore } from "./KingQueenRoundScore";

export interface KingQueenRoundScoresRequest {
    roundScores: KingQueenRoundScore[];
    expectedNightScores?: KingQueenRoundScore[];
}