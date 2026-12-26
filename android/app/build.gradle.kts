plugins { id("com.android.application") version "9.5.3" }

android {
    namespace = "io.github.profmancusoa.timeline"
    compileSdk = 36
    defaultConfig {
        applicationId = "io.github.profmancusoa.timeline"
        minSdk = 31
        targetSdk = 36
        versionCode = 17
        versionName = "1.2.0"
    }
    buildTypes {
        // La chiave in chiavi/debug.keystore. Per distribuire l'app ne serve una con password.
        release { signingConfig = signingConfigs.getByName("debug") }
    }
}

dependencies { testImplementation("junit:junit:4.13.2") }
