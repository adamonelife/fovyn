package com.fovyn.health

import java.io.IOException
import org.json.JSONArray

/** Fail closed if the new writer cannot see records already imported. */
internal fun verifyUnifiedSnapshot(snapshot:HealthSnapshot,existingExercises:JSONArray,existingSleep:JSONArray,existingDays:JSONArray,existingHeart:JSONArray){
    val exerciseIds=snapshot.exercises.map{it.sourceId}.toSet()
    val sleepIds=snapshot.sleep.map{it.sourceId}.toSet()
    val days=snapshot.daily.associateBy{it.date}
    val heart=snapshot.heartRate.associateBy{it.date}
    fun requireCoverage(rows:JSONArray,ids:Set<String>){
        for(i in 0 until rows.length())if(rows.getJSONObject(i).getString("source_record_id") !in ids)
            throw IOException("Sync paused: existing Health Connect records are missing from this device's snapshot. No data uploaded.")
    }
    requireCoverage(existingExercises,exerciseIds)
    requireCoverage(existingSleep,sleepIds)
    for(i in 0 until existingDays.length()){
        val previous=existingDays.getJSONObject(i)
        val next=days[previous.getString("local_date")]
        if(next==null||(previous.optLong("actual_steps",0)>0&&next.actualSteps==0L)||
            (previous.optDouble("active_calories",0.0)>0&&next.activeCalories==0.0)||
            (previous.optDouble("total_calories",0.0)>0&&(next.totalCalories?:0.0)<=0))
            throw IOException("Sync paused: daily health coverage differs from existing records. No data uploaded.")
    }
    for(i in 0 until existingHeart.length()){
        val previous=existingHeart.getJSONObject(i)
        if(previous.optLong("sample_count",0)>0&&(heart[previous.getString("local_date")]?.count?:0)==0L)
            throw IOException("Sync paused: existing heart-rate coverage is missing. No data uploaded.")
    }
}
