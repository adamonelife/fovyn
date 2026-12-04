package com.fovyn.health

import android.os.Bundle
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.withLock

class MainActivity:ComponentActivity(){
    override fun onCreate(savedInstanceState:Bundle?){
        super.onCreate(savedInstanceState)
        if(BuildConfig.UNIFIED_APP){
            // This candidate cannot become an uploader, including after an
            // in-place update of a previously activated unified installation.
            // The policy is the hard upload guard. Cancellation is best effort
            // so a scheduler/provider problem cannot prevent the screen opening.
            if(!SyncActivation(this).canBackground(TokenStore(this)))runCatching{SyncScheduler.cancel(this)}.onFailure{Log.w("FovynHealthCheck","Could not cancel old unified work: ${it.javaClass.simpleName}")}
            // The web's "Check data on this device" link opens the read-only
            // screen and starts one foreground check. It cannot call sync.
            setContent{UnifiedHealthScreen(close=::finish,checkOnOpen=intent?.data?.host=="sync")}
        }else{
            SyncScheduler.schedule(this)
            setContent{MaterialTheme{Surface(Modifier.fillMaxSize()){App(intent?.data?.host,::finish)}}}
        }
    }
}

@Composable private fun App(deepLinkAction:String?,close:()->Unit){
    val context=androidx.compose.ui.platform.LocalContext.current
    val store=remember{TokenStore(context)}
    val api=remember{FovynApi(store)}
    val activation=remember{SyncActivation(context)}
    val sdk=remember{HealthConnectClient.getSdkStatus(context)}
    val reader=remember(sdk){if(sdk==HealthConnectClient.SDK_AVAILABLE)HealthReader(context)else null}
    var email by remember{mutableStateOf("")};var password by remember{mutableStateOf("")};var signedIn by remember{mutableStateOf(store.load()!=null)}
    var granted by remember{mutableStateOf<Set<String>>(emptySet())};var busy by remember{mutableStateOf(false)};var message by remember{mutableStateOf("")};var error by remember{mutableStateOf("")};var lastSync by remember{mutableStateOf(store.lastSync())}
    var enabled by remember{mutableStateOf(activation.canSync(store))}
    var confirmed by remember{mutableStateOf(false)}
    var generation by remember{mutableStateOf(store.accountGeneration())}
    var backgroundError by remember{mutableStateOf(store.lastError())}
    val lifecycleOwner=LocalLifecycleOwner.current
    val scope=rememberCoroutineScope()
    val permissionLauncher=rememberLauncherForActivityResult(PermissionController.createRequestPermissionResultContract()){result->
        granted=result
        val expected=reader?.permissions?:HealthReader.requiredPermissions
        Log.i("FovynHealth","Health Connect permission result received (${result.size}/${expected.size})")
        message=if(result.containsAll(expected)){if(activation.canSync(store))"All Health Connect permissions granted. Automatic sync is enabled." else "All Health Connect permissions granted. Review data access or enable sync when ready."}else "Permission screen closed with ${result.intersect(expected).size} of ${expected.size} permissions granted."
        if(result.containsAll(expected)&&activation.canSync(store)){SyncScheduler.schedule(context);SyncScheduler.enqueueNow(context)}
    }
    fun refreshPermissions(){
        if(reader==null){granted=emptySet();return}
        scope.launch{
            try{
                granted=reader.granted()
                Log.i("FovynHealth","Health Connect permission status refreshed (${granted.size}/${reader.permissions.size})")
            }catch(e:Exception){
                Log.e("FovynHealth","Unable to read Health Connect permission status",e)
                error="Could not read Health Connect permissions: ${e.message ?: e.javaClass.simpleName}"
            }
        }
    }
    fun requestPermissions(){
        error=""
        message=""
        when(sdk){
            HealthConnectClient.SDK_AVAILABLE->try{
                val requested=reader?.permissions?:HealthReader.requiredPermissions
                Log.i("FovynHealth","Launching Health Connect permission screen for ${requested.size} permissions")
                permissionLauncher.launch(requested)
            }catch(e:Exception){
                Log.e("FovynHealth","Health Connect permission launch failed",e)
                error="Could not open Health Connect permissions: ${e.message ?: e.javaClass.simpleName}. Use Open Health Connect below and check that it is updated."
            }
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED->error="Health Connect must be installed or updated before permissions can be granted."
            else->error="Health Connect is not supported or not available on this phone."
        }
    }
    fun openHealthConnect(){
        error=""
        try{
            context.startActivity(HealthConnectClient.getHealthConnectManageDataIntent(context))
            Log.i("FovynHealth","Opened Health Connect data management")
        }catch(e:Exception){
            Log.e("FovynHealth","Unable to open Health Connect",e)
            error="Could not open Health Connect settings: ${e.message ?: e.javaClass.simpleName}"
        }
    }
    fun refreshLocalStatus(){
        val current=store.accountGeneration()
        if(current!=generation){confirmed=false;generation=current;if(BuildConfig.UNIFIED_APP&&!activation.canSync(store))SyncScheduler.cancel(context)}
        signedIn=store.load()!=null;enabled=activation.canSync(store);lastSync=store.lastSync();backgroundError=store.lastError()
    }
    fun sync(){if(reader==null||busy)return
        val expectedAccount=store.accountGeneration()
        if(expectedAccount==null||!activation.canSync(store)){error="Sign in and enable this installation before syncing.";return}
        scope.launch{busy=true;error="";message="Reading the last 14 days from Health Connect…";try{
            val snapshot=reader.snapshot(store.deviceId,"manual")
            if(!activation.canSync(store)||store.accountGeneration()!=expectedAccount)throw IllegalStateException("Account or sync activation changed. No new upload started.")
            message="Uploading securely to Fovyn…";val outcome=api.sync(snapshot,expectedAccount);lastSync=outcome.syncedAt
            message=if(outcome.status=="no_changes")"Sync complete — no new health data was available." else "Sync complete — Fovyn has been updated."
            SyncScheduler.schedule(context)
        }catch(e:Exception){if(store.accountGeneration()==expectedAccount)store.setLastError(e.message);error=e.message?:"Sync failed. Retry is safe."}finally{busy=false;refreshPermissions();refreshLocalStatus()}}}
    fun verifyAccess(){if(reader==null||busy)return;scope.launch{busy=true;error="";message="Reading Health Connect without uploading…";try{
        val snapshot=reader.snapshot(store.deviceId,"manual")
        message="Read-only check passed: ${snapshot.daily.size}-day reconciliation window, ${snapshot.exercises.size} workout records, ${snapshot.sleep.size} sleep records. No data was uploaded to Fovyn. Only records actually shared to Health Connect can be imported."
    }catch(e:Exception){error=e.message?:"Health Connect read failed.";message=""}finally{busy=false;refreshPermissions()}}}
    LaunchedEffect(reader){refreshPermissions()}
    DisposableEffect(lifecycleOwner){val observer=LifecycleEventObserver{_,event->if(event==Lifecycle.Event.ON_RESUME){refreshLocalStatus();refreshPermissions()}};lifecycleOwner.lifecycle.addObserver(observer);onDispose{lifecycleOwner.lifecycle.removeObserver(observer)}}
    LaunchedEffect(lifecycleOwner,store){lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED){while(true){refreshLocalStatus();delay(4_000)}}}
    LaunchedEffect(deepLinkAction,reader){if(deepLinkAction=="permissions")requestPermissions();if(deepLinkAction=="sync"&&signedIn&&reader!=null)sync()}
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),verticalArrangement=Arrangement.spacedBy(14.dp)){
        Text(if(BuildConfig.UNIFIED_APP)"Fovyn · Health sync" else "Fovyn Health",style=MaterialTheme.typography.headlineMedium);Text("Private automatic sync from Samsung Health through Health Connect.")
        if(BuildConfig.UNIFIED_APP)OutlinedButton(close,modifier=Modifier.fillMaxWidth()){Text("Return to Fovyn")}
        if(sdk!=HealthConnectClient.SDK_AVAILABLE)Card(Modifier.fillMaxWidth()){Column(Modifier.padding(16.dp)){Text("Health Connect unavailable",style=MaterialTheme.typography.titleMedium);Text(if(sdk==HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED)"Update or install Health Connect, then reopen this app." else "This phone does not currently support Health Connect.")}}
        Card(Modifier.fillMaxWidth()){Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){Text("1. Fovyn account",style=MaterialTheme.typography.titleMedium)
            if(BuildConfig.UNIFIED_APP){Text(if(signedIn)"Using your signed-in Fovyn account. Manage sign-in and sign-out in the main app." else "Return to Fovyn to sign in with your existing account. No separate Health Connect login is required.")}
            else if(!signedIn){OutlinedTextField(email,{email=it},Modifier.fillMaxWidth(),label={Text("Email")},singleLine=true);OutlinedTextField(password,{password=it},Modifier.fillMaxWidth(),label={Text("Password")},singleLine=true,visualTransformation=PasswordVisualTransformation());Button({scope.launch{busy=true;error="";try{api.signIn(email,password);password="";signedIn=true;SyncScheduler.schedule(context);SyncScheduler.enqueueNow(context);message="Signed in securely. Automatic sync scheduled."}catch(e:Exception){error=e.message?:"Sign-in failed"}finally{busy=false}}},enabled=!busy&&email.isNotBlank()&&password.isNotBlank()){Text("Sign in")}}
            else Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){Text("Signed in");OutlinedButton({scope.launch{busy=true;try{NativeAuthCoordinator.mutex.withLock{store.clear()};SyncScheduler.cancel(context);signedIn=false;lastSync=null;message="Signed out."}finally{busy=false}}},enabled=!busy){Text("Sign out")}}
        }}
        Card(Modifier.fillMaxWidth()){Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){Text("2. Health Connect permissions",style=MaterialTheme.typography.titleMedium);val expected=reader?.permissions?:HealthReader.requiredPermissions;Text(if(granted.containsAll(expected))"All required permissions granted." else "${granted.intersect(expected).size} of ${expected.size} permissions granted.")
            PermissionLine("Steps",HealthPermission.getReadPermission(androidx.health.connect.client.records.StepsRecord::class) in granted)
            PermissionLine("Active calories",HealthPermission.getReadPermission(androidx.health.connect.client.records.ActiveCaloriesBurnedRecord::class) in granted)
            PermissionLine("Total calories (not additional active calories)",HealthPermission.getReadPermission(androidx.health.connect.client.records.TotalCaloriesBurnedRecord::class) in granted)
            PermissionLine("Exercise",HealthPermission.getReadPermission(androidx.health.connect.client.records.ExerciseSessionRecord::class) in granted)
            PermissionLine("Sleep",HealthPermission.getReadPermission(androidx.health.connect.client.records.SleepSessionRecord::class) in granted)
            PermissionLine("Heart rate",HealthPermission.getReadPermission(androidx.health.connect.client.records.HeartRateRecord::class) in granted)
            PermissionLine("Distance",HealthPermission.getReadPermission(androidx.health.connect.client.records.DistanceRecord::class) in granted)
            if(reader?.backgroundReadAvailable==true)PermissionLine("Automatic background sync",HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND in granted)
            Button({requestPermissions()},enabled=!busy,modifier=Modifier.fillMaxWidth()){Text("Grant / review permissions")}
            OutlinedButton({openHealthConnect()},enabled=!busy,modifier=Modifier.fillMaxWidth()){Text("Open Health Connect")}
        }}
        Card(Modifier.fillMaxWidth()){Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){Text("3. Synchronise",style=MaterialTheme.typography.titleMedium);Text(lastSync?.let{"Last successful sync: $it"}?:"No successful sync yet.")
            if(BuildConfig.UNIFIED_APP){
                Text(if(enabled)"This installation is enabled as the primary sync writer." else "Uploads and background sync are disabled until you explicitly enable this installation.")
                OutlinedButton({verifyAccess()},enabled=reader!=null&&granted.containsAll(HealthReader.requiredPermissions)&&!busy,modifier=Modifier.fillMaxWidth()){Text("Check data access (no upload)")}
                if(enabled){OutlinedButton({activation.disable();SyncScheduler.cancel(context);enabled=false;confirmed=false;message="Unified sync paused. An upload already in progress may finish."},enabled=!busy,modifier=Modifier.fillMaxWidth()){Text("Pause unified sync")}}
                else{
                    Text("Keep the old companion installed for now. Two installations can reconcile the same date window; avoid enabling both writers. After read-only checks pass, pause the old companion’s sync before proceeding.",style=MaterialTheme.typography.bodySmall)
                    Row(verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){Checkbox(confirmed,{confirmed=it},enabled=signedIn&&!busy);Text("I have paused the old companion and confirmed this is the same Health Connect source phone.",Modifier.weight(1f),style=MaterialTheme.typography.bodySmall)}
                    Button({if(activation.enable(store)){enabled=true;message="Unified sync enabled. Tap Sync now to perform the first upload."}else error="Could not enable sync for the current account."},enabled=confirmed&&signedIn&&reader!=null&&granted.containsAll(HealthReader.requiredPermissions)&&!busy,modifier=Modifier.fillMaxWidth()){Text("Enable unified sync")}
                }
            }
            Text(if(reader?.backgroundReadAvailable==true&&HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND in granted)"Automatic sync runs approximately every 30 minutes when enabled, Android permits, and a network is available." else "Background sync permission unavailable or not granted; use manual sync.")
            Button({sync()},enabled=reader!=null&&signedIn&&(!BuildConfig.UNIFIED_APP||enabled)&&granted.containsAll(HealthReader.requiredPermissions)&&!busy,modifier=Modifier.fillMaxWidth()){Text(if(busy)"Working…" else "Sync now")}
            if(!backgroundError.isNullOrBlank())Text("Last sync issue: $backgroundError",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.error)
            Text("Each sync reconciles a rolling 14-day window. Repeat syncs update delayed or corrected records; use one active writer on the primary phone.",style=MaterialTheme.typography.bodySmall)}}
        if(message.isNotBlank())Text(message,color=MaterialTheme.colorScheme.primary)
        if(error.isNotBlank())Text(error,color=MaterialTheme.colorScheme.error)
        Spacer(Modifier.height(10.dp));Text("Use this on one primary Samsung phone. Keep Samsung Health connected to Health Connect and open Samsung Health after changing its permissions.",style=MaterialTheme.typography.bodySmall)
    }
}

@Composable private fun PermissionLine(label:String,granted:Boolean){
    Text("${if(granted)"✓" else "○"}  $label — ${if(granted)"Granted" else "Not granted"}",style=MaterialTheme.typography.bodyMedium)
}
