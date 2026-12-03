package com.fovyn.health

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class HealthDiagnosticsTest {
    @Test fun permissionDenialStillChecksGrantedCategories()=runBlocking{
        val calls=mutableListOf<HealthCategory>()
        val result=probeHealthCategories(setOf(HealthCategory.STEPS)){
            calls+=it;true
        }
        assertEquals(listOf(HealthCategory.STEPS),calls)
        assertEquals(HealthCheckState.AVAILABLE,result.state)
        assertTrue(result.incomplete)
        assertEquals(6,result.categories.count{it.state==HealthCheckState.PERMISSIONS_REQUIRED})
    }
    @Test fun completeEmptyReadsAreNotErrors()=runBlocking{
        val result=probeHealthCategories(HealthCategory.entries.toSet()){false}
        assertEquals(HealthCheckState.EMPTY,result.state)
        assertFalse(result.incomplete)
    }
    @Test fun zeroPermissionsProducesExplicitTerminalState()=runBlocking{
        val result=probeHealthCategories(emptySet()){throw AssertionError("Unexpected probe")}
        assertEquals(HealthCheckState.PERMISSIONS_REQUIRED,result.state)
    }
    @Test fun oneFailureDoesNotSuppressOtherData()=runBlocking{
        val result=probeHealthCategories(HealthCategory.entries.toSet()){
            if(it==HealthCategory.TOTAL_CALORIES)throw IllegalStateException("fixture")
            it==HealthCategory.SLEEP
        }
        assertEquals(HealthCheckState.AVAILABLE,result.state)
        assertTrue(result.incomplete)
        assertEquals(HealthCheckState.ERROR,result.categories.first{it.category==HealthCategory.TOTAL_CALORIES}.state)
        assertEquals("IllegalStateException",result.categories.first{it.category==HealthCategory.TOTAL_CALORIES}.diagnostic)
        assertEquals(HealthCheckState.AVAILABLE,result.categories.first{it.category==HealthCategory.SLEEP}.state)
    }
    @Test fun timeoutIsAnErrorNotZeroRecordsAndProgressTerminates()=runBlocking{
        val progress=mutableListOf<HealthCategoryResult>()
        val result=probeHealthCategories(HealthCategory.entries.toSet(),timeoutMillis=10,progress={progress+=it}){
            if(it==HealthCategory.STEPS)delay(200)
            false
        }
        assertEquals(HealthCheckState.ERROR,result.state)
        assertEquals(HealthCheckState.ERROR,result.categories.first{it.category==HealthCategory.STEPS}.state)
        assertEquals("read_timeout",result.categories.first{it.category==HealthCategory.STEPS}.diagnostic)
        assertEquals(HealthCheckState.CHECKING,progress.first().state)
        assertEquals(HealthCheckState.EMPTY,progress.last().state)
    }
    @Test fun revokedPermissionIsReportedRatherThanErrorOrEmpty()=runBlocking{
        val result=probeHealthCategories(HealthCategory.entries.toSet()){
            if(it==HealthCategory.HEART_RATE)throw SecurityException("fixture")
            false
        }
        assertEquals(HealthCheckState.PERMISSIONS_REQUIRED,result.state)
    }
    @Test fun cancellationIsNotSwallowed()=runBlocking{
        var propagated=false
        try{probeHealthCategories(setOf(HealthCategory.STEPS)){throw CancellationException("fixture")}}
        catch(e:CancellationException){propagated=true}
        assertTrue(propagated)
    }
}
