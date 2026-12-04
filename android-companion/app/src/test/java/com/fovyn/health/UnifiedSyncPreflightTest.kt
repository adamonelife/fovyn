package com.fovyn.health

import org.json.JSONArray
import org.junit.Assert.assertTrue
import org.junit.Test

class UnifiedSyncPreflightTest {
    private val snapshot=HealthSnapshot("device","Samsung",emptySet(),"2026-11-30T00:00:00Z","2026-12-01T00:00:00Z",
        listOf(DaySummary("2026-11-30",100,20.0,100.0)),emptyList(),emptyList(),listOf(HeartSummary("2026-11-30",60.0,80.0,70.0,10)),"manual")
    @Test fun completeOrEmptyPriorCoveragePasses(){
        verifyUnifiedSnapshot(snapshot,JSONArray(),JSONArray(),JSONArray("""[{"local_date":"2026-11-30","actual_steps":80,"active_calories":10,"total_calories":90}]"""),JSONArray())
    }
    @Test fun missingExerciseOrSleepBlocksUpload(){
        val prior=JSONArray("""[{"source_record_id":"previous"}]""")
        assertTrue(runCatching{verifyUnifiedSnapshot(snapshot,prior,JSONArray(),JSONArray(),JSONArray())}.isFailure)
        assertTrue(runCatching{verifyUnifiedSnapshot(snapshot,JSONArray(),prior,JSONArray(),JSONArray())}.isFailure)
    }
    @Test fun missingAggregateBlocksUpload(){
        val prior=JSONArray("""[{"local_date":"2026-11-30","actual_steps":100,"active_calories":20}]""")
        assertTrue(runCatching{verifyUnifiedSnapshot(snapshot.copy(daily=listOf(DaySummary("2026-11-30",0,0.0,null))),JSONArray(),JSONArray(),prior,JSONArray())}.isFailure)
        val heart=JSONArray("""[{"local_date":"2026-11-30","sample_count":10}]""")
        assertTrue(runCatching{verifyUnifiedSnapshot(snapshot.copy(heartRate=emptyList()),JSONArray(),JSONArray(),JSONArray(),heart)}.isFailure)
    }
}
