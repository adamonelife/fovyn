package com.fovyn.health

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.withTimeoutOrNull

/** Read-only foreground checks deliberately never create a sync snapshot. */
enum class HealthCategory(val title:String){
    STEPS("Steps"), ACTIVE_CALORIES("Active calories"), TOTAL_CALORIES("Total calories"),
    EXERCISE("Exercise"), SLEEP("Sleep"), HEART_RATE("Heart rate"), DISTANCE("Distance")
}
enum class HealthCheckState(val title:String){
    PERMISSIONS_REQUIRED("Permissions required"), PERMISSIONS_GRANTED("Permissions granted"),
    CHECKING("Checking data"), AVAILABLE("Data available"), EMPTY("No records available"), ERROR("Health Connect error")
}
data class HealthCategoryResult(val category:HealthCategory,val state:HealthCheckState,val detail:String?=null,val diagnostic:String?=null)
data class HealthCheckResult(val categories:List<HealthCategoryResult>){
    val state:HealthCheckState get()=when {
        categories.any{it.state==HealthCheckState.AVAILABLE}->HealthCheckState.AVAILABLE
        categories.any{it.state==HealthCheckState.ERROR}->HealthCheckState.ERROR
        categories.any{it.state==HealthCheckState.PERMISSIONS_REQUIRED}->HealthCheckState.PERMISSIONS_REQUIRED
        else->HealthCheckState.EMPTY
    }
    val incomplete:Boolean get()=categories.any{it.state==HealthCheckState.ERROR||it.state==HealthCheckState.PERMISSIONS_REQUIRED}
}

/** Each granted category produces its own independent, bounded result. */
suspend fun probeHealthCategories(
    allowed:Set<HealthCategory>,
    timeoutMillis:Long=5_000,
    progress:(HealthCategoryResult)->Unit={},
    probe:suspend (HealthCategory)->Boolean
):HealthCheckResult {
    return HealthCheckResult(HealthCategory.entries.map{category->
        if(category !in allowed)return@map HealthCategoryResult(category,HealthCheckState.PERMISSIONS_REQUIRED).also(progress)
        progress(HealthCategoryResult(category,HealthCheckState.CHECKING))
        val result=try{
            val present=withTimeoutOrNull(timeoutMillis){probe(category)}
            when(present){
                true->HealthCategoryResult(category,HealthCheckState.AVAILABLE)
                false->HealthCategoryResult(category,HealthCheckState.EMPTY)
                null->HealthCategoryResult(category,HealthCheckState.ERROR,"Read timed out. Retry after opening Samsung Health.","read_timeout")
            }
        }catch(e:CancellationException){throw e}
        catch(e:SecurityException){HealthCategoryResult(category,HealthCheckState.PERMISSIONS_REQUIRED,"Permission changed or Android could not grant foreground access. Reopen this screen and review permissions.","SecurityException")}
        catch(e:Exception){HealthCategoryResult(category,HealthCheckState.ERROR,"Could not read this category. Retry or open Health Connect.",e.javaClass.simpleName)}
        result.also(progress)
    })
}
