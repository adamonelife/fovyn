package com.fovyn.health

import org.junit.Assert.assertTrue
import org.junit.Assert.assertFalse
import org.junit.Test

class SyncActivationTest {
    @Test fun unifiedInstallationIsReadOnlyByDefault(){
        assertFalse(SyncActivationPolicy.canSync(true,true,"session1",null))
        assertFalse(SyncActivationPolicy.canSync(true,false,null,null))
    }
    @Test fun readOnlyCandidateRejectsEvenStalePriorApproval(){
        assertFalse(SyncActivationPolicy.canSync(true,true,"session1","session1"))
        assertFalse(SyncActivationPolicy.canSync(true,true,"session2","session1"))
        assertFalse(SyncActivationPolicy.canSync(true,false,"session1","session1"))
    }
    @Test fun pausingOrClearingApprovalStopsSync(){
        assertFalse(SyncActivationPolicy.canSync(true,true,"session1",null))
    }
    @Test fun oldCompanionKeepsItsExistingSignInBehaviour(){
        assertTrue(SyncActivationPolicy.canSync(false,true,null,null))
        assertFalse(SyncActivationPolicy.canSync(false,false,"session1","session1"))
    }
}
